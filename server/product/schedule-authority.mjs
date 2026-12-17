import { applyAvailabilityClosures, closedAvailabilityOverlaps } from '../../js/domain/availability-closures.mjs';
import { validatePublicationSupply } from "./publication-validation.mjs";
import { freestyleEligibility } from "../../js/domain/freestyle-sessions.mjs";
import { authorizeLocation } from "./rink-permissions.mjs";
import { normalizeSchedulingConfig, validateSchedulingConfig } from "../../js/domain/scheduling-config.mjs";
import { checkScheduledBooking } from "../../js/domain/booking-feasibility.mjs";
import { reviewDaySchedule, reservationLocks, daySchedulingConfig } from "../../js/domain/schedule-review.mjs";
import { optimizationContextInput, safeContextAvailability } from "../../js/domain/scheduling-context.mjs";
import { planBookingConnections, onlinePreparationReservations, preparationPlanningWindow, physicalCommuteAnchors } from "../../js/domain/schedule-connections.mjs";
import { underlyingAvailabilityTimetable, schedulingConfigForAvailability } from "../../js/domain/availability-timetable.mjs";
import { subtractAvailability } from "../../js/domain/availability-ranges.mjs";
import { dayOf, minuteOf, timeOf } from "../../js/domain/calendar-primitives.mjs";
import { active, copy, fail, range, overlaps, signature } from "./business-values.mjs";
// Availability is an effective rule source, not a persisted auto-scheduling flag.
// Stale optimizer participation/windows cannot disable explicit manual supply.
function availabilityRules(config) {
  return { ...config, workHoursSource: "availability", locations: config.locations.map(place => ({ ...place, included: true })) };
}
function configFor(data, coachId, candidate) {
  const profile = data.coachProfiles[coachId];
  if (!profile) fail("coach-unavailable", "教练尚未发布资料。", 409);
  const supplied = candidate ?? data.scheduling.configs[coachId];
  const config = normalizeSchedulingConfig(supplied, profile.servedRinks || []);
  const validation = config.enabled ? config : availabilityRules(config);
  // Normalization's legacy numeric clamping must not turn an explicitly bad
  // manual-mode policy into a valid rule while changing its source.
  if (!config.enabled) for (const key of ["sameRinkGap", "travelBuffer"]) {
    if (supplied?.[key] !== undefined) validation[key] = supplied[key];
  }
  const errors = validateSchedulingConfig(validation);
  if (errors.length) fail("config", "排程规则无效。", 422, { messages: errors });
  return config;
}
// Apply the existing pure precedence once at the authoritative day boundary.
// Validate the resolved raw lunch policy, rather than normalizing missing/bad
// values into defaults that could silently disable a dated constraint.
function configForDay(data, coachId, date, config = configFor(data, coachId)) {
  const policies = data.scheduling.dateOverrides.filter(row => row.coachId === coachId && row.date === date && row.kind === "lunch-policy");
  if (policies.length > 1) fail("config", "同一日期不能存在多个午休策略。", 422, { date });
  const effective = daySchedulingConfig(config, data.scheduling, coachId, date);
  if (effective === config) return config;
  const errors = validateSchedulingConfig(effective.enabled ? effective : availabilityRules(effective));
  if (errors.length) fail("config", "日期排程规则无效。", 422, { date, messages: errors });
  return effective;
}
function ruleContext(data, coachId, config, now, time) {
  const wall = time.wall(now);
  return {
    slots: data.slots,
    planning: data.scheduling,
    blocked: data.blockedExceptions,
    config,
    profile: data.coachProfiles[coachId],
    calendarStep: 30,
    fullDayEnd: "24:00",
    locations: config.locations.map((place) => place.name),
    today: wall.date,
    now: { getTime: () => now.getTime(), getHours: () => Number(wall.time.slice(0, 2)), getMinutes: () => Number(wall.time.slice(3)), getSeconds: () => wall.second }
  };
}
// One person may hold both a coach and a student identity (Hazel, 2026-12-17).
// A lesson occupies both people, so check each person's other role as well.
function personConflict(data, candidate, users) {
  const busy = (row) => active(row) && row.id !== candidate.replacesBookingId && overlaps(row, candidate);
  const coachUser = users.find((user) => user.coachId && user.coachId === candidate.coachId);
  if (coachUser && data.slots.some((row) => busy(row) && row.studentUserId === coachUser.id)) fail("coach-conflict", "教练在此时段以学生身份另有课程。", 409);
  const studentUser = candidate.studentUserId ? users.find((user) => user.id === candidate.studentUserId) : null;
  if (studentUser?.coachId && data.slots.some((row) => busy(row) && row.coachId === studentUser.coachId)) fail("student-conflict", "你在此时段有自己的授课预约。", 409);
}
function bookingAllowed(data, candidate, { requireOpen = false, now, time, users, config = configFor(data, candidate.coachId) } = {}) {
  range(candidate);
  if (users) personConflict(data, candidate, users);
  if (requireOpen && closedAvailabilityOverlaps(data.scheduling, candidate)) fail("not-open", "所选时段已被明确关闭。", 409);
  config = configForDay(data, candidate.coachId, candidate.date, config);
  if (!config.enabled) config = availabilityRules(config);
  authorizeLocation(data, candidate.coachId, candidate.location);
  const physical = config.locations.filter((place) => place.included).map((place) => place.name);
  if (candidate.location !== "Zoom" && !physical.includes(candidate.location)) fail("location", "请选择教练提供的真实地点。");
  const studentConflict = data.slots.find((row) => active(row) && row.id !== candidate.replacesBookingId && row.studentUserId && row.studentUserId === candidate.studentUserId && overlaps(row, candidate));
  if (studentConflict) fail("student-conflict", "学生在此时段已有预约。", 409);
  const closures = data.rinks.filter((rink) => rink.name === candidate.location).flatMap((rink) => rink.closures || []);
  if (data.rinks.some((rink) => rink.name === candidate.location && rink.active === false) || closures.some((closure) => overlaps(closure, candidate))) fail("rink-closed", "冰场此时段不开放，既有预约保留。", 409);
  const session = freestyleEligibility(candidate, data.freestyleSessions, data.rinks);
  if (!session.allowed) fail("freestyle-session", "单节课程须完整位于同一冰场的一个有效 Freestyle Session 内，冰票另购。", 409);
  const locks = [...reservationLocks(data.scheduling, candidate.coachId, candidate.date), ...data.blockedExceptions.filter((row) => row.coachId === candidate.coachId && row.date === candidate.date).map((row) => ({ ...row, kind: "rest", locked: true }))];
  const wall = time.wall(now), currentMinute = candidate.date === wall.date ? minuteOf(wall.time) : 0;
  const notBefore = currentMinute + (candidate.date === wall.date && wall.second ? 1 : 0);
  const result = checkScheduledBooking({ candidate, bookings: data.slots, locks, config: { ...config, enabled: true, workHoursSource: "availability" }, availability: requireOpen ? data.slots : [...data.slots, candidate], requireOpen, currentMinute, notBefore });
  if (!result.allowed) fail(result.reason, result.message, 409, result.issue ? { issue: result.issue } : void 0);
  return { ...result, matchingSessions: session.matches };
}
function previewSchedule(data, coachId, config, dates, now, time) {
  const context = ruleContext(data, coachId, config, now, time);
  const days = dates.map((date) => {
    const input = optimizationContextInput(context, coachId, date, configForDay(data, coachId, date, config), context.now);
    return { ...reviewDaySchedule(input), coachId, notBefore: input.notBefore };
  });
  return { config, days, basis: signature({ coachId, config, slots: data.slots.filter((row) => row.coachId === coachId), scheduling: data.scheduling, blocked: data.blockedExceptions, freestyleSessions: data.freestyleSessions, rinks: data.rinks }) };
}
// Booking changes tighten only unusable supply. They never optimize locations,
// rewrite accepted lessons, or silently publish a coach's unrelated draft.
function settleBookingDay(data, coachId, date, now, time, idFactory) {
  data.slots = applyAvailabilityClosures(data.slots, data.scheduling);
  const configured = configForDay(data, coachId, date);
  const source = !configured.enabled ? underlyingAvailabilityTimetable(data.slots, data.scheduling, data.blockedExceptions, coachId, date, date) : null;
  const config = source ? schedulingConfigForAvailability(availabilityRules(configured), source.map(row => ({ ...row, coachId, booked: false })), coachId, date) : configured;
  const current = time.wall(now);
  data.scheduling.blocks = data.scheduling.blocks.filter((block) => block.derivedBy !== "product-booking" || block.coachId !== coachId || block.date !== date || block.locked || block.date === current.date && minuteOf(block.start) < minuteOf(current.time));
  const bookings = data.slots.filter((row) => row.coachId === coachId && row.date === date && active(row));
  const locks = [...reservationLocks(data.scheduling, coachId, date), ...data.blockedExceptions.filter((row) => row.coachId === coachId && row.date === date).map((row) => ({ ...row, kind: "rest", locked: true }))];
  const requiredRests = (config.rests || []).filter((rest) => rest.days.includes(dayOf(date))).map((rest) => ({ ...rest, kind: "rest", source: "rest-rule" }));
  if (config.lunch.mode === "fixed") requiredRests.push({ kind: "rest", source: "lunch", start: config.lunch.start, end: config.lunch.end });
  const policyRests = requiredRests.filter((rest) => !locks.some((lock) => lock.kind === "rest" && lock.start === rest.start && lock.end === rest.end));
  const occupied = [...locks, ...policyRests];
  const analysis = planBookingConnections({ date, lessons: [...bookings, ...physicalCommuteAnchors(locks)], config, rests: occupied, preparationWindow: preparationPlanningWindow(config, date, date === current.date ? time.currentMinute(now) : 0, date === current.date ? minuteOf(current.time) : 0) });
  // Existing unrelated legacy conflicts do not cancel accepted appointments.
  // The candidate was checked before reserve; retain diagnostic suggestions.
  if (analysis.issues.length) {
    data.scheduling.suggestions = data.scheduling.suggestions.filter((row) => row.coachId !== coachId || row.date !== date);
    data.scheduling.suggestions.push({ id: idFactory(), coachId, date, reason: "booking-change", issues: analysis.issues });
    return;
  }
  const newBlocks = [...analysis.connections.map((row) => ({ ...row, kind: "commute", source: "generated" })), ...onlinePreparationReservations(bookings, config, [...occupied, ...analysis.lunch ? [analysis.lunch] : []], preparationPlanningWindow(config, date, date === current.date ? time.currentMinute(now) : 0, date === current.date ? minuteOf(current.time) : 0)).map((row) => ({ ...row, start: timeOf(row.from), end: timeOf(row.until), relatedBookingIds: [row.bookingId] })), ...policyRests, ...analysis.lunch ? [analysis.lunch] : []];
  data.scheduling.blocks.push(...newBlocks.filter((block) => date > current.date || date === current.date && minuteOf(block.start) >= time.currentMinute(now)).map((row) => ({ ...row, id: idFactory(), coachId, date, derivedBy: "product-booking" })));
  const context = ruleContext(data, coachId, config, now, time);
  const started = data.slots.filter((row) => !row.booked && row.coachId === coachId && row.date === date && date === current.date && minuteOf(row.start) < time.currentMinute(now));
  const safe = safeContextAvailability(context, [date], coachId);
  data.slots = [...safe.filter((row) => row.booked || !started.some((original) => original.coachId === row.coachId && original.date === row.date && original.location === row.location && minuteOf(original.start) < minuteOf(row.end) && minuteOf(original.end) > minuteOf(row.start))), ...started];
}
function validatePublishedCandidate(data, coachId, dates, config, now, time) {
  for (const date of dates) {
    const wall = time.wall(now), currentMinute = date === wall.date ? minuteOf(wall.time) : 0;
    const locks = [...reservationLocks(data.scheduling, coachId, date), ...data.blockedExceptions.filter((row) => row.coachId === coachId && row.date === date).map((row) => ({ ...row, kind: "rest", locked: true }))];
    const source = underlyingAvailabilityTimetable(data.slots, data.scheduling, data.blockedExceptions, coachId, date, date);
    const effective = schedulingConfigForAvailability(configForDay(data, coachId, date, config), source.map((row) => ({ ...row, coachId, booked: false })), coachId, date);
    const input = { date, coachId, config: effective, bookings: data.slots, locks, currentMinute, notBefore: date === wall.date ? time.currentMinute(now) : 0 };
    const open = data.slots.filter(row => row.coachId === coachId && row.date === date && !row.booked && minuteOf(row.start) >= input.notBefore);
    const issues = validatePublicationSupply(open, input);
    if (issues.length) {
      const messages = [...new Set(issues.map(issue => issue.message))];
      fail("schedule", `${date}：${messages.join(" ")} 已有预约保持不变。`, 409, { date, issues, messages });
    }
  }
}
function clipOpenAroundBookings(open, bookings, idFactory) {
  return open.flatMap((row) => subtractAvailability(row, bookings.filter((booking) => active(booking) && booking.coachId === row.coachId)).map((part) => ({ ...copy(part), id: part.start === row.start && part.end === row.end ? row.id : idFactory(), booked: false, availabilityLocation: row.availabilityLocation || row.location })));
}
export {
  bookingAllowed,
  personConflict,
  clipOpenAroundBookings,
  configFor,
  previewSchedule,
  settleBookingDay,
  validatePublishedCandidate
};
