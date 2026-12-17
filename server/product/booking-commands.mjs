import { servesAsCoach } from "./user-identity.mjs";
import { resolveWeeklySupply, weeklySourceDate } from '../../js/domain/weekly-supply.mjs';
import { profileIsPublished } from "./profile-values.mjs";
import { reserveBooking, cancelBookingInSchedule, changeBookingInSchedule } from "../../js/domain/bookings.mjs";
import { resolveCancellationLeadMinutes } from "../../js/domain/booking-policy.mjs";
import { minuteOf, timeOf } from "../../js/domain/calendar-primitives.mjs";
import { isValidLessonPrice } from "../../js/domain/pricing.mjs";
import { bookingAllowed, settleBookingDay } from "./schedule-authority.mjs";
import { active, copy, fail, keys, signature, text } from "./business-values.mjs";
function ownedBooking(ctx, id) {
  const booking = ctx.data.slots.find((row) => row.id === id && active(row));
  if (!booking) fail("not-found", "预约不存在或不再有效。", 404);
  if (!(ctx.actor.role === "student" && booking.studentUserId === ctx.actor.id || ctx.actor.role === "coach" && booking.coachId === ctx.actor.coachId)) fail("forbidden", "无权操作此预约。", 403);
  return booking;
}
function cancellationAllowed(ctx, booking) {
  const profile = ctx.data.coachProfiles[booking.coachId] || {};
  const lead = resolveCancellationLeadMinutes(profile.cancellationLeadMinutes);
  const cutoff = ctx.time.instant(booking.date, booking.start).getTime() - lead * 6e4;
  if (ctx.now.getTime() > cutoff) fail("cancellation-policy", "当前预约不符合取消窗口。", 409, { leadMinutes: lead, cutoff: new Date(cutoff).toISOString() });
}
function advanceAllowed(ctx, booking, minutes = 120) {
  if (ctx.time.instant(booking.date, booking.start).getTime() - ctx.now.getTime() < minutes * 6e4) fail("booking-lead", `普通预约须至少提前 ${minutes} 分钟。`, 409);
  ctx.time.instant(booking.date, booking.end);
}
function customer(ctx, payload, original) {
  // Only a new booking derives contact identity from the authenticated student.
  // An existing unclaimed record must never inherit a coach's identity/email.
  const student = original ? copy(original.student || {}) : {name:ctx.actor.name,email:ctx.actor.email,note:""};
  if(payload.attendeeName !== undefined)student.name = text(payload.attendeeName,"上课人",100);
  if(payload.note !== undefined) {
    if(typeof payload.note !== "string" || payload.note.length > 2000)fail("invalid","备注无效或过长。");
    student.note = payload.note;
  }
  return student;
}
function pickedBooking(ctx, payload, original = null) {
  const stored = ctx.data.slots.find(row => row.id === payload.slotId && !row.booked);
  const date = stored?.date || weeklySourceDate(payload.slotId);
  if (!date) fail("not-open", "开放时段已变化。", 409);
  let resolved = null, source = null;
  for (const coachId of stored ? [stored.coachId] : new Set(ctx.data.scheduling.templates.map(row => row.coachId))) {
    const candidate = resolveWeeklySupply(ctx.data.slots, ctx.data.scheduling, ctx.data.blockedExceptions, coachId, date, date);
    const match = candidate.find(row => row.id === payload.slotId && !row.booked);
    if (match) { resolved = candidate; source = match; break; }
  }
  if (!source) fail("not-open", "每周来源已变化，请刷新后重新选择。", 409);
  // Materialize only this requested day inside the existing atomic transaction.
  // The undo 'before' snapshot was captured before this expansion.
  ctx.data.slots = resolved;
  if (original && source.coachId !== original.coachId) fail("forbidden", "不能通过改期更换教练。", 403);
  const coach = ctx.store.listUsers().find((user) => servesAsCoach(user, source.coachId));
  if (!coach) fail("coach-unavailable", "教练当前不能接受新预约。", 409);
  if (coach.id === (original ? original.studentUserId : ctx.actor.id)) fail("self-booking", "不能预约自己的教练课程。", 409);
  const profile = ctx.data.coachProfiles[source.coachId];
  if (!profileIsPublished(profile)) fail("coach-unavailable", "教练尚未完成有效课程资料。", 409);
  const lesson = profile?.lessonOptions?.find((row) => row.id === (payload.lessonId || original?.lessonId));
  if (!lesson) fail("lesson-unavailable", "已保存课程选项不存在。", 409);
  const sameLesson = original && lesson.id === original.lessonId;
  const duration = sameLesson ? minuteOf(original.end) - minuteOf(original.start) : Number(lesson.duration);
  const start = payload.start || source.start, end = timeOf(minuteOf(start) + duration);
  if (minuteOf(start) < minuteOf(source.start) || minuteOf(start) >= minuteOf(source.end)) fail("not-open", "所选开始时间不在开放时段内。", 409);
  // Offers start at the open range's own start, a Freestyle Session's start
  // (availability-query intersects both) or on the 15-minute grid.
  const sessionStart = ctx.data.freestyleSessions.some(row => row.date === source.date && row.start === start);
  if (start !== source.start && !sessionStart && minuteOf(start) % 15 !== 0) fail("start-grid", "开始时间须为开放时段起点或整 15 分钟。", 422);
  const location = source.location === "Any served rink" ? payload.location : source.location;
  if (payload.location && source.location !== "Any served rink" && payload.location !== source.location) fail("location", "不能更改此开放时段的地点。");
  return {
    id: original?.id || ctx.idFactory(),
    coachId: source.coachId,
    date: source.date,
    start,
    end,
    location,
    availabilityLocation: source.availabilityLocation || source.location,
    booked: true,
    status: "Booked",
    lessonId: lesson.id,
    lessonName: sameLesson ? original.lessonName : lesson.name,
    lessonDuration: sameLesson ? original.lessonDuration ?? duration : duration,
    lessonPrice: sameLesson ? original.lessonPrice : lesson.price,
    studentUserId: original ? original.studentUserId : ctx.actor.id,
    student: customer(ctx, payload, original),
    version: Number(original?.version || 0) + 1,
    bookedAt: original?.bookedAt || ctx.now.toISOString()
  };
}
function negotiatedBooking(ctx, request) {
  const proposal = request.proposal;
  const original = request.bookingId ? ctx.data.slots.find((row) => row.id === request.bookingId && active(row)) : null;
  if (original && (original.coachId !== request.coachId || !request.studentUserId || original.studentUserId !== request.studentUserId)) fail("ownership-protected", "商议与原预约的真实所有权不一致。", 409);
  if (request.bookingId && !original) fail("booking-changed", "原预约已变化，不能达成当前提案。", 409);
  if (original && signature(original) !== request.originalBookingSignature) fail("booking-changed", "原预约已变化，请重新商议。", 409);
  if (ctx.time.instant(proposal.date, proposal.start) <= ctx.now) fail("proposal-time", "提案上课时间已开始。", 409);
  if (!isValidLessonPrice(proposal.price)) fail("proposal-price", "商议价格无效。");
  const candidate = {
    ...original,
    id: original?.id || ctx.idFactory(),
    coachId: request.coachId,
    date: proposal.date,
    start: proposal.start,
    end: proposal.end,
    location: proposal.location,
    lessonId: proposal.lessonId,
    lessonName: proposal.lessonName,
    lessonDuration: proposal.duration,
    lessonPrice: proposal.price,
    booked: true,
    status: "Booked",
    studentUserId: request.studentUserId,
    student: original?.student || copy(request.student),
    specialRequestId: request.id,
    version: Number(original?.version || 0) + 1,
    bookedAt: original?.bookedAt || ctx.now.toISOString()
  };
  bookingAllowed(ctx.data, { ...candidate, replacesBookingId: original?.id }, { now: ctx.now, time: ctx.time, users: ctx.store.listUsers() });
  const result = original ? changeBookingInSchedule(ctx.data.slots, original.id, { ...candidate, modifiedAt: ctx.now.toISOString() }, { createId: ctx.idFactory, calendarStep: 30 }) : reserveBooking(ctx.data.slots, candidate);
  ctx.data.slots = result.slots;
  for (const date of new Set([original?.date, candidate.date].filter(Boolean))) settleBookingDay(ctx.data, candidate.coachId, date, ctx.now, ctx.time, ctx.idFactory);
  return result.booking;
}
const rowChanges = (before, after) => {
  const a = new Map(before.map((row) => [row.id, row])), b = new Map(after.map((row) => [row.id, row]));
  return [.../* @__PURE__ */ new Set([...a.keys(), ...b.keys()])].filter((id) => signature(a.get(id) ?? null) !== signature(b.get(id) ?? null)).map((id) => ({ id, before: a.get(id) || null, after: b.get(id) || null }));
};
function recordBookingUndo(ctx, before) {
  const token = ctx.idFactory();
  ctx.data.bookingUndo = ctx.data.bookingUndo.filter((row) => row.actorId !== ctx.actor.id).concat(ctx.data.bookingUndo.filter((row) => row.actorId === ctx.actor.id).slice(-29));
  ctx.data.bookingUndo.push({ token, actorId: ctx.actor.id, actorRole: ctx.actor.role, coachId: ctx.actor.coachId || null, at: ctx.now.toISOString(), slots: rowChanges(before.slots, ctx.data.slots), blocks: rowChanges(before.scheduling.blocks, ctx.data.scheduling.blocks), suggestions: rowChanges(before.scheduling.suggestions, ctx.data.scheduling.suggestions) });
  return token;
}
function restoreRows(current, changes) {
  for (const change of changes) {
    const latest = current.find((row) => row.id === change.id) || null;
    if (signature(latest) !== signature(change.after)) fail("undo-conflict", "相关预约或供给已变化，无法安全撤销。", 409);
  }
  const ids = new Set(changes.map((change) => change.id));
  return [...current.filter((row) => !ids.has(row.id)), ...changes.flatMap((change) => change.before ? [copy(change.before)] : [])];
}
// Product decision (Hazel, 2026-12-17): a coach may change the attendee, note
// and time without the student's consent, but every change is logged. The log
// lives on the booking (visible to both parties) and in the append-only audit
// table, which survives an undo of the booking itself.
const changedFacts = (row) => ({ date: row.date, start: row.start, end: row.end, location: row.location, attendeeName: row.student?.name ?? null, note: row.student?.note ?? null });
function recordBookingChange(ctx, original, result) {
  const before = changedFacts(original), after = changedFacts(result.booking);
  const fields = Object.keys(before).filter((key) => before[key] !== after[key]);
  if (!fields.length) return;
  const entry = { at: ctx.now.toISOString(), actorId: ctx.actor.id, actorRole: ctx.actor.role, actorName: ctx.actor.name, fields, before: Object.fromEntries(fields.map((key) => [key, before[key]])), after: Object.fromEntries(fields.map((key) => [key, after[key]])) };
  const booking = { ...result.booking, changeLog: [...(original.changeLog || []), entry] };
  result.booking = booking;
  result.slots = result.slots.map((row) => row.id === booking.id ? booking : row);
  ctx.auditDetails = { bookingId: booking.id, change: entry };
}
function bookingCommand(ctx, type, payload) {
  if (type === "undo-booking") {
    keys(payload, ["token"]);
    const history = ctx.data.bookingUndo.filter((row) => row.actorId === ctx.actor.id);
    const operation = history.at(-1);
    if (!operation || operation.token !== payload.token) fail("undo-unavailable", "只能撤销本人仍有效的最后一次预约操作。", 409);
    if (operation.actorRole !== ctx.actor.role || operation.coachId !== (ctx.actor.coachId || null)) fail("undo-unavailable", "操作身份已变化，无法安全撤销。", 409);
    for (const change of operation.slots) if ([change.before, change.after].some((row) => row && active(row) && ctx.time.instant(row.date, row.start) <= ctx.now)) fail("undo-past", "不能撤销已开始的预约安排。", 409);
    ctx.data.slots = restoreRows(ctx.data.slots, operation.slots);
    ctx.data.scheduling.blocks = restoreRows(ctx.data.scheduling.blocks, operation.blocks);
    ctx.data.scheduling.suggestions = restoreRows(ctx.data.scheduling.suggestions, operation.suggestions || []);
    for (const change of operation.slots.filter((change2) => active(change2.before || {}))) {
      if (ctx.time.instant(change.before.date, change.before.start) <= ctx.now) fail("undo-past", "不能撤销已开始的预约安排。", 409);
      bookingAllowed(ctx.data, { ...change.before, replacesBookingId: change.id }, { now: ctx.now, time: ctx.time, users: ctx.store.listUsers() });
    }
    ctx.data.bookingUndo = ctx.data.bookingUndo.filter((row) => row.token !== operation.token);
    return { undone: true };
  }
  keys(payload, type === "book" ? ["slotId", "lessonId", "location", "start", "attendeeName", "note"] : type === "modify-booking" ? ["bookingId", "slotId", "lessonId", "location", "start", "attendeeName", "note"] : ["bookingId"]);
  // Operations below replace arrays/records; capture owned pre-operation rows
  // and store only their reversible differences, never a workspace snapshot.
  const before = { slots: ctx.data.slots, scheduling: { blocks: ctx.data.scheduling.blocks, suggestions: ctx.data.scheduling.suggestions } };
  let result, original;
  if (type === "book") {
    if (ctx.actor.role !== "student") fail("forbidden", "请使用学生身份预约。", 403);
    const candidate = pickedBooking(ctx, payload);
    advanceAllowed(ctx, candidate);
    bookingAllowed(ctx.data, candidate, { requireOpen: true, now: ctx.now, time: ctx.time, users: ctx.store.listUsers() });
    result = reserveBooking(ctx.data.slots, candidate);
  } else {
    original = ownedBooking(ctx, payload.bookingId);
    if (type === "cancel-booking") {
      cancellationAllowed(ctx, original);
      result = cancelBookingInSchedule(ctx.data.slots, original.id, ctx.actor, { now: ctx.now, createId: ctx.idFactory, calendarStep: 30 });
      result.booking.notifications = [...original.notifications || [], { type: "booking-cancelled", channel: "service-event", at: ctx.now.toISOString(), externalDelivery: false }];
    } else if (!payload.slotId) {
      if (Object.keys(payload).some((key) => !["bookingId", "attendeeName", "note"].includes(key))) fail("invalid", "改期须选择新的开放时段或通过商议。");
      if (ctx.time.instant(original.date, original.end) <= ctx.now) fail("ended", "已结束课程不能修改。", 409);
      const booking = { ...original, student: customer(ctx, payload, original), version: Number(original.version || 0) + 1 };
      result = { booking, slots: ctx.data.slots.map((row) => row.id === booking.id ? booking : row) };
    } else {
      const candidate = pickedBooking(ctx, payload, original);
      if (ctx.time.instant(original.date, original.start) <= ctx.now) fail("started", "已开始课程不能改期。", 409);
      advanceAllowed(ctx, candidate);
      bookingAllowed(ctx.data, { ...candidate, replacesBookingId: original.id }, { requireOpen: true, now: ctx.now, time: ctx.time, users: ctx.store.listUsers() });
      result = changeBookingInSchedule(ctx.data.slots, original.id, { ...candidate, modifiedAt: ctx.now.toISOString() }, { createId: ctx.idFactory, calendarStep: 30 });
    }
  }
  if (type === "modify-booking") recordBookingChange(ctx, original, result);
  ctx.data.slots = result.slots;
  if (type !== "modify-booking" || payload.slotId) for (const date of new Set([original?.date, result.booking.date].filter(Boolean))) settleBookingDay(ctx.data, result.booking.coachId, date, ctx.now, ctx.time, ctx.idFactory);
  return { bookingId: result.booking.id, undoToken: recordBookingUndo(ctx, before), externalNotification: false };
}
export {
  bookingCommand,
  negotiatedBooking,
  ownedBooking
};
