import { resolveWeeklySupply } from './weekly-supply.mjs';
import { retainOnlineBufferSource } from "./schedule-connections.mjs";
import { revealAvailabilityUnderOverlay } from "./availability-draft.mjs";
import { reviewDaySchedule, retainsRestWithoutLunch, daySchedulingConfig, reservationLocks, inspectScheduleDay } from "./schedule-review.mjs";
import { availabilityTimetable, underlyingAvailabilityTimetable, weeklyAvailabilityTimetable, schedulingConfigForAvailability } from "./availability-timetable.mjs";
import { planOpenAvailabilityChange } from "./open-availability-operations.mjs";
import { generateDaySchedule } from "./automatic-scheduling.mjs";
import { checkScheduledBooking } from "./booking-feasibility.mjs";
import { minuteOf, timeOf, dayOf } from "./calendar-primitives.mjs";
import { canFitLessonFromSlot, findSlotAt, getAvailabilitySlotsCoveredByLesson, slotOverlapsBlockedException } from "./scheduling.mjs";

/** Complete read-only input, selected once at the runtime boundary. No saved flag,
 * state lookup or implicit blocked/profile source is permitted in computations.
 * Slots/planning/blocked retain unknown persisted fields; computations do not mutate.
 * @typedef {{ slots: object[], planning: object, blocked: object[], config: object,
 * profile: object, calendarStep: number, fullDayEnd: string, locations: string[],
 * today: string, now: Date }} SchedulingContext
 */
export function fitLesson(context, slot, duration) {
  return canFitLessonFromSlot(slot, duration, context.slots, context.blocked, context.calendarStep, context.fullDayEnd);
}
export const findContextSlot = (context, coachId, date, minutes) => findSlotAt(context.slots, coachId, date, minutes);
export const coveredContextSlots = (context, slot, duration) => getAvailabilitySlotsCoveredByLesson(slot, duration, context.slots, context.blocked);
export const overlapsContextBlock = (context, slot) => slotOverlapsBlockedException(slot, context.blocked);
export const weeklyContextAvailability = (context, coachId, start) => weeklyAvailabilityTimetable(context.slots, context.planning, coachId, start);
export const underlyingContextAvailability = (context, coachId, start, end) => underlyingAvailabilityTimetable(context.slots, context.planning, context.blocked, coachId, start, end);

export function generateContextScheduleDay(context, coachId, date, config = context.config, preserveOverrides = false, sourceDate = date) {
  const planning = context.planning;
  if (config.workHoursSource === "availability") {
    const slots = preserveOverrides ? weeklyContextAvailability(context, coachId, sourceDate).map((range) => ({ ...range, coachId, date: sourceDate, booked: false })).filter((range) => range.weekday === dayOf(date)) : underlyingContextAvailability(context, coachId, sourceDate, sourceDate).map((range) => ({ ...range, coachId, booked: false }));
    config = schedulingConfigForAvailability(config, slots, coachId, date, sourceDate);
  }
  const overrides = preserveOverrides ? planning.dateOverrides.filter((item) => item.coachId === coachId && item.date === date && item.source === "manual").map((item) => ({ ...item, kind: item.location === "Unavailable" ? "rest" : "open", locked: true })) : [];
  const locks = [...planning.locks, ...overrides, ...context.blocked.filter((item) => item.coachId === coachId && item.date === date).map((item) => ({ ...item, kind: "rest", locked: true, source: "manual" }))];
  return generateDaySchedule({ date, coachId, config, bookings: context.slots, locks, durations: context.profile.lessonOptions?.map((lesson) => lesson.duration) || [30] });
}


export function optimizationContextInput(context, coachId, date, config = context.config, now = context.now) {
  const planning = context.planning;
  const basis = planning.dateOverrides.find((item) => item.coachId === coachId && item.date === date && item.kind === "optimization-basis");
  const source = basis
    ? underlyingAvailabilityTimetable(basis.ranges.map((range) => ({ ...range, coachId, date, booked: false })), { ...planning, dateOverrides: planning.dateOverrides.filter((item) => item.source === "manual" || item.source === "weekly") }, context.blocked, coachId, date, date)
    : underlyingContextAvailability(context, coachId, date, date);
  const dayConfig = schedulingConfigForAvailability({ ...config, workHoursSource: "availability" }, source.map((range) => ({ ...range, coachId, booked: false })), coachId, date);
  const currentMinute = date === context.today ? now.getHours() * 60 + now.getMinutes() : 0;
  const editableMinute = currentMinute + (date === context.today && now.getSeconds() > 0 ? 1 : 0);
  const started = context.slots.filter((slot) => slot.coachId === coachId && slot.date === date && !slot.booked && minuteOf(slot.start) < editableMinute && minuteOf(slot.end) > editableMinute);
  const notBefore = Math.max(editableMinute, ...started.map((slot) => minuteOf(slot.end)));
  const locks = [...planning.locks, ...planning.blocks.filter((block) => block.coachId === coachId && block.date === date && (minuteOf(block.start) < notBefore || block.locked || retainsRestWithoutLunch(block, config))).map((block) => ({ ...retainOnlineBufferSource(block), source: block.locked || retainsRestWithoutLunch(block, config) ? "manual" : block.source, locked: true, purpose: block.source === "lunch" ? "lunch" : block.purpose, origin: block.origin || block.from, destination: block.destination || block.to })), ...context.blocked.map((item) => ({ ...item, kind: "rest", locked: true, source: "manual" }))]
    .filter((item) => item.coachId === coachId && item.date === date);
  return { date, coachId, supply: source, config: dayConfig, bookings: context.slots, locks, notBefore, currentMinute, durations: context.profile.lessonOptions?.map((lesson) => lesson.duration) || [30] };
}

export function reviewContextScheduleDay(context, coachId, date, config, now = context.now) {
  return reviewOptimizationInput(optimizationContextInput(context, coachId, date, config, now));
}

export function checkContextBooking(context, candidate, { requireOpen = false } = {}) {
  const planning = context.planning;
  const config = { ...daySchedulingConfig(context.config, planning, candidate.coachId, candidate.date), enabled: true, workHoursSource: "availability" };
  const slots = resolveWeeklySupply(context.slots, planning, context.blocked, candidate.coachId, candidate.date, candidate.date);
  const blocks = reservationLocks(planning, candidate.coachId, candidate.date);
  const currentMinute = candidate.date === context.today ? context.now.getHours() * 60 + context.now.getMinutes() : 0;
  const notBefore = currentMinute + (candidate.date === context.today && context.now.getSeconds() > 0 ? 1 : 0);
  return checkScheduledBooking({ candidate, config, bookings: slots, locks: [...blocks, ...context.blocked.map((item) => ({ ...item, kind: "rest", locked: true }))], availability: requireOpen ? slots : [...slots, candidate], requireOpen, currentMinute, notBefore });
}

export function compileSafeContextAvailability(context, affectedDates, coachId) {
  const { slots, planning, config } = context;
  if (!config.enabled) return { slots, metadataSources: Object.fromEntries(slots.filter(row => !row.booked && row.coachId === coachId).map(row => [row.id, row.id])), closedMinutes: 0 };
  const durations = context.profile.lessonOptions?.map((lesson) => Number(lesson.duration)) || [30];
  const locks = [...planning.locks, ...planning.blocks.filter((block) => block.kind === "rest").map((block) => ({ ...block, purpose: block.source === "lunch" ? "lunch" : block.purpose, locked: true })), ...context.blocked.map((block) => ({ ...block, kind: "rest", locked: true }))];
  const result = slots.filter((slot) => slot.coachId !== coachId || slot.booked || !affectedDates.includes(slot.date));
  const metadata = result.filter(row => !row.booked && row.coachId === coachId).map(row => [row.id, row.id]);
  const openSlots = slots.filter((item) => item.coachId === coachId && !item.booked && affectedDates.includes(item.date));
  const intervals = new Map(), byDate = new Map();
  for (const slot of slots.filter((item) => item.coachId === coachId && affectedDates.includes(item.date))) {
    if (!byDate.has(slot.date)) byDate.set(slot.date, []);
    byDate.get(slot.date).push(slot);
  }
  const exactIds = new Set();
  for (const date of affectedDates) for (const range of availabilityTimetable(openSlots, coachId, date, date)) {
    if (minuteOf(range.start) % 15 === 0 && minuteOf(range.end) % 15 === 0) continue;
    const dayConfig = daySchedulingConfig(config, planning, coachId, date);
    const locations = range.location === "Any served rink" ? dayConfig.locations.filter((place) => place.included).map((place) => place.name) : [range.location];
    if (locations.some((location) => checkScheduledBooking({ candidate: { ...range, coachId, location }, bookings: byDate.get(date), availability: byDate.get(date), config: dayConfig, locks }).allowed)) range.slotIds.forEach((id) => exactIds.add(id));
  }
  result.push(...openSlots.filter((slot) => exactIds.has(slot.id)));
  metadata.push(...openSlots.filter(slot => exactIds.has(slot.id)).map(slot => [slot.id, slot.id]));
  for (const slot of openSlots.filter((slot) => !exactIds.has(slot.id))) for (let start = Math.ceil(minuteOf(slot.start) / 15) * 15; start < minuteOf(slot.end); start += 15) {
    for (const duration of durations) {
      const candidate = { ...slot, start: timeOf(start), end: timeOf(start + duration) };
      const day = byDate.get(slot.date);
      const dayConfig = daySchedulingConfig(config, planning, coachId, slot.date);
      if (checkScheduledBooking({ candidate, bookings: day, config: dayConfig, locks, availability: day, requireOpen: true }).allowed) {
        if (!intervals.has(slot.date)) intervals.set(slot.date, []);
        intervals.get(slot.date).push({ location: slot.location, start, end: start + duration });
      }
    }
  }
  const emitted = new Set();
  for (const slot of openSlots.filter((slot) => !exactIds.has(slot.id))) for (let start = minuteOf(slot.start); start + 15 <= minuteOf(slot.end); start += 15) {
    const key = `${slot.date}|${slot.location}|${start}`;
    const protectedOpen = planning.locks.some((lock) => lock.coachId === coachId && lock.date === slot.date && lock.kind === "open" && lock.location === slot.location && start >= minuteOf(lock.start) && start + 15 <= minuteOf(lock.end));
    if (!emitted.has(key) && (protectedOpen || intervals.get(slot.date)?.some((range) => range.location === slot.location && start >= range.start && start + 15 <= range.end))) {
      const id = `${slot.id}-${start}`;
      emitted.add(key); result.push({ ...slot, id, start: timeOf(start), end: timeOf(start + 15) });
      metadata.push([id, slot.id]);
    }
  }
  const minutes = rows => rows.filter(row => !row.booked && row.coachId === coachId && affectedDates.includes(row.date))
    .reduce((total, row) => total + minuteOf(row.end) - minuteOf(row.start), 0);
  return { slots: result, metadataSources: Object.fromEntries(metadata), closedMinutes: minutes(slots) - minutes(result) };
}
// Publication can only close editable supply. Started rows remain facts; the
// underlying projection stays available to non-edit callers and shares rules.
export function compileEditableAvailability(context, dates, coachId) {
  const compiled = compileSafeContextAvailability(context, dates, coachId);
  if (!dates.includes(context.today)) return compiled;
  const minute = context.now.getHours() * 60 + context.now.getMinutes() + (context.now.getSeconds() ? 1 : 0);
  const started = context.slots.filter(row => row.coachId === coachId && !row.booked && row.date === context.today && minuteOf(row.start) < minute);
  if (!started.length) return compiled;
  const ids = new Set(started.map(row => row.id));
  const slots = [...compiled.slots.filter(row => !ids.has(compiled.metadataSources[row.id])), ...started];
  const metadataSources = Object.fromEntries(slots.filter(row => !row.booked && row.coachId === coachId)
    .map(row => [row.id, ids.has(row.id) ? row.id : compiled.metadataSources[row.id]]));
  const minutes = rows => rows.filter(row => !row.booked && row.coachId === coachId && dates.includes(row.date))
    .reduce((total, row) => total + minuteOf(row.end) - minuteOf(row.start), 0);
  return { slots, metadataSources, closedMinutes: minutes(context.slots) - minutes(slots) };
}

// Callers needing only the safe slot projection (including the server's booking
// settlement) share the compiler; no second feasibility implementation exists.
export function safeContextAvailability(context, affectedDates, coachId) {
  return compileSafeContextAvailability(context, affectedDates, coachId).slots;
}

export function contextBookingEffects(context, coachId, slots, planning, dates) {
  const suggestions = [];
  for (const date of dates) {
    const config = daySchedulingConfig(context.config, planning, coachId, date);
    const issues = inspectScheduleDay({ date, coachId, bookings: slots, config, planning });
    if (issues.length) suggestions.push({ id: `${coachId}-${date}`, coachId, date, reason: "booking-change", issues });
  }
  return { blocks: [], suggestions };
}

// New edit-model path. The runtime owner supplies the model and selected overlay;
// no undo snapshots, pending-deletion maps or unsaved-ID sets enter pure planning.
export function planContextOpenAvailabilityChange(context, coachId, removals, additions, scope, options = {}) {
  const { draftModel, overlayId, ...planningOptions } = options;
  const underlying = options.restoreUnderlying && draftModel
    ? revealAvailabilityUnderOverlay(draftModel, overlayId, removals) : options.underlying || [];
  return planOpenAvailabilityChange({ removals, additions, scope, slots: context.slots,
    planning: context.planning, blocked: context.blocked,
    week: weeklyContextAvailability(context, coachId, scope.start), coachId, today: context.today,
    locations: ["Any served rink", "Zoom", ...context.profile.servedRinks],
    ...planningOptions, underlying });
}

export function reviewOptimizationInput(input) {
  const day = reviewDaySchedule(input);
  return { ...day, open: day.open.filter(range => minuteOf(range.start) >= input.notBefore), blocks: day.blocks.filter(block => block.locked || minuteOf(block.start) >= input.notBefore), notBefore: input.notBefore };
}
