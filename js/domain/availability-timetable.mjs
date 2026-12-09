import { resolveWeeklySupply } from './weekly-supply.mjs';
import { applyAvailabilityClosures, availabilityClosuresOn } from './availability-closures.mjs';
import { dayOf, dayOf as weekdayOf } from "./calendar-primitives.mjs";
import { isScheduledBooking } from "./booking-status.mjs";
import { subtractAvailability, availabilityRangesOverlap } from './availability-ranges.mjs';

// A read-only projection of the shared availability, never a second editing draft.
export function availabilityTimetable(slots, coachId, start, end) {
  const ranges = [];
  for (const slot of slots.filter((item) => item.coachId === coachId && !item.booked && item.date >= start && item.date <= end).slice().sort((a, b) => a.date.localeCompare(b.date) || a.location.localeCompare(b.location) || a.start.localeCompare(b.start))) {
    const last = ranges.at(-1);
    if (last && last.date === slot.date && last.location === slot.location && last.end === slot.start && (last.note || '') === (slot.note || '')) {
      last.end = slot.end;
      last.slotIds.push(slot.id);
    } else ranges.push({ date: slot.date, start: slot.start, end: slot.end, location: slot.location, ...(slot.note ? { note: slot.note } : {}), slotIds: [slot.id] });
  }
  return ranges.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

// Reconstruct the editable supply beneath reference bookings. Overrides remain in
// the existing scheduling draft, so closing a booked period never edits a booking.
export function underlyingAvailabilitySupply(slots, planning, blocked, coachId, start, end) {
  // Model capture uses sentinel bounds: only its existing facts, never enumerate infinity.
  if (start !== "0000-01-01" && end !== "9999-12-31") slots = resolveWeeklySupply(slots, planning, blocked, coachId, start, end);
  const owned = slots.filter((slot) => slot.coachId === coachId && slot.date >= start && slot.date <= end);
  // Keep the legacy global record order while visiting only the affected date.
  // Linked positions preserve the placement/order of split remnants exactly.
  const dates = new Map();
  let first = null;
  let last = null;
  function insert(range, after = last) {
    const node = { range, previous: after, next: after ? after.next : first };
    if (node.previous) node.previous.next = node;
    else first = node;
    if (node.next) node.next.previous = node;
    else last = node;
    if (!dates.has(range.date)) dates.set(range.date, new Set());
    dates.get(range.date).add(node);
    return node;
  }
  function remove(node) {
    if (node.previous) node.previous.next = node.next;
    else first = node.next;
    if (node.next) node.next.previous = node.previous;
    else last = node.previous;
    dates.get(node.range.date).delete(node);
  }
  function subtract(block) {
    for (const node of [...(dates.get(block.date) || [])]) {
      if (!availabilityRangesOverlap(node.range, block)) continue;
      const parts = subtractAvailability(node.range, [block]);
      if (!parts.length) remove(node);
      else {
        node.range = parts[0];
        let previous = node;
        for (const part of parts.slice(1)) previous = insert(part, previous);
      }
    }
  }

  for (const booking of owned.filter((slot) => isScheduledBooking(slot))) {
    const sources = booking.consumedAvailabilitySlots?.length ? booking.consumedAvailabilitySlots : [{ ...booking, location: booking.availabilityLocation || booking.location }];
    for (const source of sources) insert({ ...source, id: undefined, coachId, date: booking.date, start: source.start > booking.start ? source.start : booking.start, end: source.end < booking.end ? source.end : booking.end, location: source.availabilityLocation || source.location, booked: false });
  }
  for (const slot of owned.filter((item) => !item.booked)) {
    subtract(slot);
    insert(slot);
  }
  for (const item of planning.dateOverrides.filter((range) => range.coachId === coachId && range.date >= start && range.date <= end)) {
    subtract(item);
    if (item.kind !== 'rest' && item.location && item.location !== 'Unavailable') insert({ ...item, id: undefined, booked: false });
  }
  for (const block of blocked.filter((item) => item.coachId === coachId)) subtract(block);
  const supply = [];
  for (let node = first; node; node = node.next) if (node.range.start < node.range.end) supply.push(node.range);
  return applyAvailabilityClosures(supply, planning);
}
export function underlyingAvailabilityTimetable(slots, planning, blocked, coachId, start, end) {
  return availabilityTimetable(underlyingAvailabilitySupply(slots, planning, blocked, coachId, start, end), coachId, start, end).map((range) => ({ ...range, slotIds: range.slotIds.filter(Boolean) }));
}

export function schedulingConfigForAvailability(config, slots, coachId, date, sourceDate = date) {
  const ranges = slots.filter((slot) => slot.coachId === coachId && slot.date === sourceDate && (!slot.booked || slot.status !== 'Cancelled'));
  const day = dayOf(date);
  const starts = ranges.map((slot) => slot.start).sort(), ends = ranges.map((slot) => slot.end).sort();
  const open = availabilityTimetable(ranges, coachId, sourceDate, sourceDate);
  const candidates = new Set(config.locations.map((place) => place.name));
  const explicit = [...new Set(open.map((range) => range.location))].filter((name) => name && !candidates.has(name) && !["Any served rink", "Zoom", "Unavailable"].includes(name));
  const locations = [...config.locations, ...explicit.map((name) => ({ name }))].map((location) => {
    // Calendar supply is the only time/place constraint. Legacy participation
    // flags and separately entered windows must not restrict the current draft.
    const windows = open.filter((range) => range.location === location.name || range.location === "Any served rink" && candidates.has(location.name))
      .map((range) => ({ days: [day], start: range.start, end: range.end }));
    return { ...location, included: true, windows };
  });
  return {
    ...config,
    workHoursSource: undefined,
    workDays: config.workDays.map((work, index) => index === day ? { enabled: open.length > 0, start: starts[0] || "00:00", end: ends.at(-1) || "00:00" } : work),
    locations
  };
}

export { weekdayOf };
export function dateForWeekday(start, weekday) {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + (weekday - weekdayOf(start) + 7) % 7);
  return date.toISOString().slice(0, 10);
}

// Legacy calendars have materialized occurrences rather than explicit weekly rules.
// Require a majority of at least two independent occurrences; a special day is not a rule.
export function weeklyAvailabilityTimetable(slots, planning, coachId, start) {
  const template = planning.templates.filter((item) => item.coachId === coachId && item.workWeek && item.effectiveFrom <= start && (!item.effectiveUntil || item.effectiveUntil >= start)).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  if (template) return closeWeek(template.workWeek, planning, coachId, start);
  // Optimized occurrences retain their original supply solely for inference of
  // legacy weekly calendars. Templates and future weekly rules remain untouched.
  const bases = planning.dateOverrides.filter((item) => item.coachId === coachId && item.kind === "optimization-basis");
  const baseDates = new Set(bases.map((item) => item.date));
  slots = [...slots.filter((slot) => slot.coachId !== coachId || !baseDates.has(slot.date)), ...bases.flatMap((item) => item.ranges.map((range) => ({ ...range, coachId, date: item.date, booked: false })))];
  const specialDates = new Set(planning.dateOverrides.filter((item) => item.coachId === coachId && item.source === 'manual').map((item) => item.date));
  const regular = slots.filter((slot) => slot.coachId === coachId && !specialDates.has(slot.date) && (!slot.booked || String(slot.status).toLowerCase() !== 'cancelled'));
  const result = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const days = regular.filter((slot) => weekdayOf(slot.date) === weekday);
    const dates = new Set(days.map((slot) => slot.date));
    const minute = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const time = (value) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
    const points = [...new Set(days.flatMap((slot) => [minute(slot.start), minute(slot.end)]))].sort((a, b) => a - b);
    const locations = [...new Set(days.map((slot) => slot.availabilityLocation || slot.location))];
    const recurring = [];
    for (let index = 0; index < points.length - 1; index++) for (const location of locations) {
      const from = points[index], until = points[index + 1];
      const supporting = new Set(days.filter((slot) => (slot.availabilityLocation || slot.location) === location && minute(slot.start) <= from && minute(slot.end) >= until).map((slot) => slot.date));
      if (supporting.size >= 2 && supporting.size > dates.size / 2) recurring.push({ coachId, date: start, start: time(from), end: time(until), location });
    }
    result.push(...availabilityTimetable(recurring, coachId, start, start).map(({ start, end, location }) => ({ weekday, start, end, location })));
  }
  return closeWeek(result, planning, coachId, start);
}

function closeWeek(week, planning, coachId, start) {
  // A single-date closure/reopening never becomes the source of a weekly rule.
  const rows = planning.dateOverrides.filter(row => row.kind !== 'availability-closure' || row.recurrence === 'weekly-from')
    .filter(row => !(row.source === 'manual' && row.reopensClosureIds));
  if (!rows.some(row => row.kind === 'availability-closure' && row.coachId === coachId)) return week.map(range => ({ ...range }));
  const recurring = { ...planning, dateOverrides: rows };
  return week.flatMap(range => {
    const date = dateForWeekday(start, range.weekday);
    return subtractAvailability({ ...range, date }, availabilityClosuresOn(recurring, coachId, date)).map(part => ({ ...range, start: part.start, end: part.end }));
  });
}

export function patchWeeklyAvailability(week, weekday, start, end, location = null, note = "") {
  const retained = week.flatMap((range) => {
    if (range.weekday !== weekday || range.end <= start || range.start >= end) return [range];
    return [range.start < start ? { ...range, end: start } : null, range.end > end ? { ...range, start: end } : null].filter(Boolean);
  });
  if (location && location !== 'Unavailable') retained.push({ weekday, start, end, location, ...(note ? { note } : {}) });
  return retained.sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
}
