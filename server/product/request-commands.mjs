import { personConflict } from "./schedule-authority.mjs";
import { servesAsCoach } from "./user-identity.mjs";
import { addBookingRequestMessage, proposeBookingRequestVersion, acceptBookingRequest, canAcceptBookingRequest, endBookingRequest, extendBookingRequest, getBookingRequestStatus, calculateRequestExpiry } from "../../js/domain/booking-requests.mjs";
import { isValidLessonPrice } from "../../js/domain/pricing.mjs";
import { minuteOf } from "../../js/domain/calendar-primitives.mjs";
import { fail, keys, object, range, signature, text } from "./business-values.mjs";
import { negotiatedBooking, ownedBooking } from "./booking-commands.mjs";
const maxOpenRequests = 20;
function proposalFor(ctx, input, coachId, original) {
  keys(input, ["date", "start", "end", "location", "lessonId", "price"]);
  range(input);
  if (ctx.time.instant(input.date, input.start) <= ctx.now) fail("proposal-time", "请填写未来的提案时间。");
  ctx.time.instant(input.date, input.end);
  const profile = ctx.data.coachProfiles[coachId];
  const lesson = profile?.lessonOptions?.find((row) => row.id === (input.lessonId || original?.lessonId));
  if (!lesson && !original) fail("lesson-unavailable", "请指定已保存的课程。");
  const price = input.price === void 0 ? original?.lessonPrice ?? lesson.price : input.price;
  if (!isValidLessonPrice(price) || price === null || typeof price === "boolean") fail("proposal-price", "商议价格须为非负数，最多两位小数。");
  const location = text(input.location, "提案地点", 200);
  if (location !== "Zoom" && !profile?.servedRinks?.includes(location)) fail("location", "请选择教练提供的实体地点或 Zoom。");
  return { date: input.date, start: input.start, end: input.end, location, lessonId: lesson?.id || original.lessonId, lessonName: lesson?.name || original.lessonName, duration: minuteOf(input.end) - minuteOf(input.start), price: Number(price) };
}
function partyRequest(ctx, id) {
  const request = ctx.data.bookingRequests.find((row) => row.id === id);
  if (!request) fail("not-found", "商议记录不存在。", 404);
  if (!(ctx.actor.role === "student" && request.studentUserId === ctx.actor.id || ctx.actor.role === "coach" && request.coachId === ctx.actor.coachId)) fail("forbidden", "无权访问此商议。", 403);
  if (getBookingRequestStatus(request, ctx.now) !== "negotiating") fail("request-not-actionable", "商议已经达成、结束或到期。", 409);
  return request;
}
function requestCommand(ctx, type, payload) {
  if (type === "create-request") {
    keys(payload, ["coachId", "bookingId", "proposal", "message"]);
    if (ctx.actor.role !== "student") fail("forbidden", "学生方创建商议，教练方可回复和提出新版本。", 403);
    const coach = ctx.store.listUsers().find((row) => servesAsCoach(row, payload.coachId));
    if (!coach || !ctx.data.coachProfiles[payload.coachId]) fail("coach-unavailable", "教练尚不能接收商议。", 409);
    if (coach.id === ctx.actor.id) fail("self-booking", "不能向自己的教练身份发起商议。", 409);
    const original = payload.bookingId ? ownedBooking(ctx, payload.bookingId) : null;
    if (original && original.coachId !== payload.coachId) fail("forbidden", "原预约教练不匹配。", 403);
    if (original && ctx.time.instant(original.date, original.start) <= ctx.now) fail("started", "已开始课程不能商议改期。", 409);
    const proposal = { ...proposalFor(ctx, payload.proposal, payload.coachId, original), version: 1 };
    personConflict(ctx.data, { ...proposal, coachId: payload.coachId, studentUserId: ctx.actor.id, replacesBookingId: original?.id }, ctx.store.listUsers());
    // Bound open negotiations per student; each one is stored in the workspace.
    const open = ctx.data.bookingRequests.filter((row) => row.studentUserId === ctx.actor.id && getBookingRequestStatus(row, ctx.now) === "negotiating");
    if (open.length >= maxOpenRequests) fail("request-limit", `进行中的商议最多 ${maxOpenRequests} 条，请先结束或等待已有商议。`, 409);
    const request2 = { id: ctx.idFactory(), coachId: payload.coachId, studentUserId: ctx.actor.id, student: { name: ctx.actor.name, email: ctx.actor.email }, type: original ? "booking-change" : "special-booking", bookingId: original?.id || null, originalBookingSignature: original ? signature(original) : null, proposal, status: "negotiating", proposerRole: "student", acceptedBy: ["student"], waitingFor: "coach", createdAt: ctx.now.toISOString(), expiresAt: calculateRequestExpiry(ctx.now, proposal, ctx.time.instant), events: [{ type: "proposal-created", actorRole: "student", at: ctx.now.toISOString(), proposalVersion: 1 }] };
    if (payload.message) request2.events.push({ type: "message", actorRole: "student", actorName: ctx.actor.name, message: text(payload.message, "消息", 4e3), at: ctx.now.toISOString() });
    ctx.data.bookingRequests.push(request2);
    return { requestId: request2.id, proposalVersion: 1, externalNotification: false };
  }
  const allowed = { "message-request": ["requestId", "message"], "propose-request": ["requestId", "proposal"], "accept-request": ["requestId", "proposalVersion"], "end-request": ["requestId"], "extend-request": ["requestId"] };
  keys(payload, allowed[type]);
  const request = partyRequest(ctx, payload.requestId);
  let next;
  if (type === "message-request") next = addBookingRequestMessage(request, ctx.actor.role, ctx.actor.name, text(payload.message, "消息", 4e3), ctx.now);
  if (type === "propose-request") {
    const original = request.bookingId ? ctx.data.slots.find((row) => row.id === request.bookingId) : null;
    object(payload.proposal,"提案");
    const prior = Object.fromEntries(["date","start","end","location","lessonId","price"].filter(key=>Object.hasOwn(request.proposal,key)).map(key=>[key,request.proposal[key]]));
    const proposed = proposalFor(ctx, {...prior,...payload.proposal}, request.coachId, original);
    personConflict(ctx.data, { ...proposed, coachId: request.coachId, studentUserId: request.studentUserId, replacesBookingId: original?.id }, ctx.store.listUsers());
    next = proposeBookingRequestVersion(request, proposed, ctx.actor.role, ctx.now, ctx.time.instant);
  }
  if (type === "accept-request") {
    if (payload.proposalVersion !== request.proposal.version) fail("proposal-version", "提案版本已变化，请检查后重新接受。", 409);
    if (!canAcceptBookingRequest(request, ctx.actor.role, ctx.now)) fail("request-not-actionable", "当前方案不能由该方接受。", 409);
    next = acceptBookingRequest(request, ctx.actor.role, ctx.now);
    if (next === request) fail("request-not-actionable", "当前不轮到该方接受。", 409);
    negotiatedBooking(ctx, next);
  }
  if (type === "end-request") next = endBookingRequest(request, ctx.actor.role, ctx.actor.name, ctx.now);
  if (type === "extend-request") {
    next = extendBookingRequest(request, ctx.actor.role, ctx.now, ctx.time.instant);
  }
  // Pure legacy request helpers mark local demo events. Service events truthfully
  // represent durable agreement and never pretend an external send occurred.
  next.events = (next.events || []).map((event, index) => {
    if (index < (request.events || []).length) return event;
    const { demo, ...value } = event;
    return value;
  });
  ctx.data.bookingRequests = ctx.data.bookingRequests.map((row) => row.id === request.id ? next : row);
  return { requestId: next.id, status: next.status, proposalVersion: next.proposal.version, externalNotification: false };
}
export {
  requestCommand
};
