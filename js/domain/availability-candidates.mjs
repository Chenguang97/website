import { isOnlineBuffer } from "./schedule-connections.mjs";
// Pure availability candidate construction. Runtime owner supplies all source
// records, profile/lesson, range scope, IDs and date arithmetic explicitly.
import { createAvailabilitySlot, createOptimizationSlot } from "./availability-slot.mjs";
import { subtractAvailability } from "./availability-ranges.mjs";
import { isActiveBooking, slotSort } from "./scheduling.mjs";
import { recordDateOverride, setWeeklyTemplate, setWeeklyTemplateLifetime } from "./planning-draft.mjs";
import { recordAvailabilityPlan } from "./availability-provenance.mjs";
import { retainsRestWithoutLunch } from "./schedule-review.mjs";
import { underlyingAvailabilityTimetable, weekdayOf } from "./availability-timetable.mjs";
import { schedulingConfigFingerprint } from "./scheduling-config.mjs";
import { looseMinuteOf as minutesFromTime, timeOf as timeFromMinutes } from "./calendar-primitives.mjs";
const copy = (value) => JSON.parse(JSON.stringify(value));
function createSlot(coachId, date, start, end, location, note, lesson, createId) {
  return createAvailabilitySlot({ id: createId(), coachId, date, start, end, location, note, lesson });
}
function buildOpenAvailabilityCandidate({
  slots,
  planning: sourcePlanning,
  model,
  coachId,
  plan,
  scope,
  lesson,
  createId,
  addDays,
  restoreUnderlying = false,
  restoration = [],
  sourceRemovals = plan.removed,
  supplyReplacement = false
}) {
  const beforeIds = new Set(slots.map(row => row.id));
  const bookings = slots.filter((slot) => slot.coachId === coachId && isActiveBooking(slot));
  let open = slots.filter((slot) => !slot.booked).flatMap((slot) => {
    if (slot.coachId !== coachId) return [slot];
    const cuts = plan.removed.filter((range) => range.date === slot.date).map((range) => ({ ...range, coachId }));
    return subtractAvailability(slot, cuts).map((part, index) => part.start === slot.start && part.end === slot.end ? part : { ...part, id: createId() });
  });
  for (const range of plan.added) for (const part of subtractAvailability(range, bookings)) {
    open.push(createSlot(coachId, part.date, part.start, part.end, part.location, part.note || "", lesson, createId));
  }
  const planning = { ...sourcePlanning };
  if (supplyReplacement) planning.dateOverrides = sourcePlanning.dateOverrides.flatMap(item => item.coachId === coachId && item.kind === 'open'
    ? subtractAvailability(item, plan.removed).map((part, index) => part === item ? item : { ...part, id: createId() }) : [item]);
  const record = (range, location) => {
    if (scope.mode === 'weekly') {
      planning.dateOverrides = planning.dateOverrides.flatMap(item => item.coachId === coachId && item.source === 'weekly' && item.reopensClosureIds
        ? subtractAvailability(item, [range]).map((part, index) => index ? { ...part, id: createId() } : part) : [item]);
      const closes = planning.dateOverrides.some(item => item.coachId === coachId && item.kind === 'availability-closure'
        && (item.date === range.date || item.recurrence === 'weekly-from' && item.date <= range.date && weekdayOf(item.date) === weekdayOf(range.date)));
      if (location !== 'Unavailable' && closes) {
        recordDateOverride(planning, createId, coachId, range.date, range.start, range.end, location, 'weekly', range.note);
        return;
      }
    }
    if (scope.mode === "dates") recordDateOverride(planning, createId, coachId, range.date, range.start, range.end, location, "manual", range.note);
    else for (const booking of bookings.filter((item) => item.date === range.date && item.start < range.end && item.end > range.start)) {
      recordDateOverride(planning, createId, coachId, range.date, range.start > booking.start ? range.start : booking.start, range.end < booking.end ? range.end : booking.end, location, "weekly", range.note);
    }
  };
  if (!supplyReplacement) plan.removed.forEach((range) => record(range, "Unavailable"));
  plan.added.forEach((range) => record(range, range.location));
  if (scope.mode === "weekly") {
    if (scope.end === null) setWeeklyTemplateLifetime(planning, { createId, addDaysIso: addDays }, coachId, plan.week, scope, planning.editingScopes?.[coachId] || scope);
    else setWeeklyTemplate(planning, { createId, addDaysIso: addDays }, coachId, plan.week, scope);
    if (scope.end === null) {
      const template = planning.templates.at(-1);
      open = open.map(row => row.coachId === coachId && !beforeIds.has(row.id) ? { ...row, weeklyTemplateId: template.id } : row);
    }
  }
  const own = (ranges) => ranges.map((range) => ({ ...range, coachId }));
  const availabilityModel = recordAvailabilityPlan(model, { id: createId(), removed: own(plan.removed), added: own(plan.added), restoreUnderlying, restoration: own(restoration), sourceRemovals: own(sourceRemovals), provenance: { kind: "open-edit", coachId, scope: copy(scope) } });
  const nextSlots = [...open, ...slots.filter((slot) => slot.booked)].sort(slotSort);
  return { slots: nextSlots, planning, availabilityModel, displayKinds: Object.fromEntries(open.filter(row => !beforeIds.has(row.id)).map(row => [row.id, "range"])) };
}
function buildOptimizationCandidate({
  slots,
  planning: sourcePlanning,
  model,
  coachId,
  config,
  days,
  scope,
  profile,
  blocked,
  createId
}) {
  const planning = { ...sourcePlanning };
  if (days.some((day) => day.date < scope.start || day.date > scope.end)) throw new Error("\u65B9\u6848\u65E5\u671F\u8D85\u51FA\u6240\u9009\u8303\u56F4\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u3002");
  const bases = days.map((day) => planning.dateOverrides.find((item) => item.coachId === coachId && item.date === day.date && item.kind === "optimization-basis") || { id: createId(), coachId, date: day.date, kind: "optimization-basis", source: "optimization", ranges: underlyingAvailabilityTimetable(slots, planning, blocked, coachId, day.date, day.date) });
  const mutable = (slot) => !slot.booked && slot.location !== "Zoom" && days.some((day) => day.date === slot.date && minutesFromTime(slot.start) >= (day.notBefore || 0));
  const dates = new Set(days.map((day) => day.date));
  const previousOpen = slots.filter((slot) => slot.coachId === coachId && mutable(slot));
  const lesson = profile.lessonOptions?.[0] || { name: "\u79C1\u6559\u8BFE", duration: 30, price: 60 };
  const generated = days.flatMap((day) => day.open.filter((open) => minutesFromTime(open.start) >= (day.notBefore || 0)).flatMap((open) => {
    const slots2 = [];
    for (let start = minutesFromTime(open.start); start < minutesFromTime(open.end); start += 15) {
      const slot = createOptimizationSlot({ id: createId(), coachId, date: day.date, start: timeFromMinutes(start), end: timeFromMinutes(Math.min(start + 15, minutesFromTime(open.end))), location: open.location, lesson, planningSource: open.locked ? "manual" : "generated" });
      slots2.push(slot);
    }
    return slots2;
  }));
  const nextSlots = [...slots.filter((slot) => slot.coachId !== coachId || !mutable(slot)), ...generated].sort(slotSort);
  planning.blocks = [...planning.blocks.filter((block) => block.coachId !== coachId || !dates.has(block.date) || block.locked || block.source === "manual" || retainsRestWithoutLunch(block, config) || days.some((day) => day.date === block.date && minutesFromTime(block.start) < (day.notBefore || 0))), ...days.flatMap((day) => day.blocks.filter((block) => block.source !== "manual" && !block.locked))];
  planning.dateOverrides = [
    ...planning.dateOverrides.filter((item) => item.coachId !== coachId || !dates.has(item.date) || item.kind === "availability-closure" || item.source === "manual" || item.source === "weekly"),
    ...bases,
    ...days.flatMap((day) => [
      ...day.open.map((open) => ({ ...open, id: createId(), coachId, kind: "open", source: "optimization" })),
      ...day.blocks.filter((block) => block.source !== "manual" && !(isOnlineBuffer(block) && block.locked)).map((block) => ({ id: createId(), coachId, date: day.date, start: block.start, end: block.end, kind: "rest", location: "Unavailable", source: "optimization" })),
      { id: createId(), coachId, date: day.date, kind: "lunch-policy", lunch: day.lunchPolicy || config.lunch, source: "optimization" }
    ])
  ];
  planning.suggestions = planning.suggestions.filter((item) => item.coachId !== coachId || !dates.has(item.date));
  planning.configs = { ...planning.configs, [coachId]: { ...config, enabled: true, version: Number(config.version || 0) + 1 } };
  planning.generatedConfigFingerprints = { ...planning.generatedConfigFingerprints, [coachId]: schedulingConfigFingerprint(planning.configs[coachId]) };
  const availabilityModel = recordAvailabilityPlan(model, { id: createId(), removed: previousOpen, added: generated, provenance: { kind: "optimization", coachId } });
  return { slots: nextSlots, planning, availabilityModel, displayKinds: Object.fromEntries(generated.map(row => [row.id, "optimization"])) };
}
function buildAvailabilitySafetyCandidate({ slots, safe, model, createId }) {
  const removed = slots.filter((slot) => !slot.booked).flatMap((slot) => subtractAvailability(
    slot,
    safe.filter((next) => !next.booked && next.coachId === slot.coachId && next.location === slot.location)
  ));
  return {
    slots: [...safe.filter((slot) => !slot.booked), ...slots.filter((slot) => slot.booked)].sort(slotSort),
    availabilityModel: recordAvailabilityPlan(model, { id: createId(), removed, added: [], provenance: { kind: "safety" } })
  };
}
export {
  buildAvailabilitySafetyCandidate,
  buildOpenAvailabilityCandidate,
  buildOptimizationCandidate
};
