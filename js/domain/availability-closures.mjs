import { minuteOf, dayOf, timeOf } from './calendar-primitives.mjs';
import { isCalendarDate } from './calendar-date.mjs';
import { subtractAvailability } from './availability-ranges.mjs';

export const isAvailabilityClosure = row => row?.kind === 'availability-closure';
export function validAvailabilityClosure(row) {
  return isAvailabilityClosure(row) && ['once', 'weekly-from'].includes(row.recurrence)
    && isCalendarDate(row.date) && minuteOf(row.start) >= 0 && minuteOf(row.start) < 1440
    && minuteOf(row.end) > minuteOf(row.start) && minuteOf(row.end) <= 1440
    && row.location === 'Unavailable' && row.source === 'calendar'
    && (row.effectiveUntil === undefined || row.recurrence === 'weekly-from' && isCalendarDate(row.effectiveUntil) && row.effectiveUntil >= row.date);
}

export function availabilityClosureAppliesOn(row, date) {
  return isAvailabilityClosure(row) && (!row.effectiveUntil || date <= row.effectiveUntil)
    && (row.date === date || row.recurrence === 'weekly-from' && row.date <= date && dayOf(row.date) === dayOf(date));
}

// A closure constrains supply, never established lessons or required rests.
// Later explicit manual openings can reopen a single occurrence. A weekly rule
// or a booking cancellation cannot implicitly undo this persisted instruction.
export function availabilityClosuresOn(planning, coachId, date) {
  let cuts = (planning?.dateOverrides || []).filter(row => row.coachId === coachId && availabilityClosureAppliesOn(row, date)).map(row => ({ ...row, date }));
  for (const row of planning?.dateOverrides || []) {
    if (row.coachId !== coachId || row.date !== date || row.kind !== 'open' || !['manual', 'weekly'].includes(row.source) || row.location === 'Unavailable' || !Array.isArray(row.reopensClosureIds)) continue;
    cuts = cuts.flatMap(cut => row.reopensClosureIds.includes(cut.id) ? subtractAvailability(cut, [row]) : [cut]);
  }
  return cuts;
}

function fragmentId(source, start, end, index) {
  const suffix = `:closure:${start}:${end}:${index}`;
  if (source.length + suffix.length <= 180) return source + suffix;
  // Existing service IDs may already fill the wire limit. Keep the parent in
  // explicit metadataSources, never truncate it or parse an ID to infer lineage.
  let hash = 0xcbf29ce484222325n;
  for (let at = 0; at < source.length; at++) hash = BigInt.asUintN(64, (hash ^ BigInt(source.charCodeAt(at))) * 0x100000001b3n);
  return `closure-${hash.toString(16)}-${start}-${end}-${index}`;
}

export function compileAvailabilityClosures(slots, planning) {
  const metadataSources = [];
  if (!(planning?.dateOverrides || []).some(isAvailabilityClosure)) return { slots, metadataSources };
  const cache = new Map();
  const result = slots.flatMap(slot => {
    if (slot.booked) return [slot];
    const key = JSON.stringify([slot.coachId, slot.date]);
    if (!cache.has(key)) cache.set(key, {
      cuts: availabilityClosuresOn(planning, slot.coachId, slot.date),
      replacements: (planning.dateOverrides || []).filter(row => row.kind === 'availability-closure' && row.purpose === 'paste' && row.coachId === slot.coachId && row.date === slot.date),
    });
    const { cuts, replacements } = cache.get(key);
    const boundaries = replacements.filter(row => minuteOf(row.start) < minuteOf(slot.end) && minuteOf(row.end) > minuteOf(slot.start));
    // A replacement's outside fragments keep stable identity/lineage whether
    // its copied interior is reopened or remains blank. Never parse an ID.
    const points = [...new Set([minuteOf(slot.start), minuteOf(slot.end), ...boundaries.flatMap(row => [Math.max(minuteOf(slot.start), minuteOf(row.start)), Math.min(minuteOf(slot.end), minuteOf(row.end))])])].sort((a, b) => a - b);
    const segments = boundaries.length ? points.slice(0, -1).map((from, i) => ({ ...slot, start: timeOf(from), end: timeOf(points[i + 1]) })) : [slot];
    return segments.flatMap(segment => subtractAvailability(segment, cuts)).map((part, index) => {
      if (part === slot || part.start === slot.start && part.end === slot.end) return slot;
      const fragment = { ...part, id: slot.id == null ? slot.id : fragmentId(String(slot.id), minuteOf(part.start), minuteOf(part.end), boundaries.length ? 0 : index) };
      if (typeof slot.id === "string") metadataSources.push([fragment.id, slot.id]);
      return fragment;
    });
  });
  return { slots: result, metadataSources };
}
export function applyAvailabilityClosures(slots, planning) { return compileAvailabilityClosures(slots, planning).slots; }

export function closedAvailabilityOverlaps(planning, range) {
  return availabilityClosuresOn(planning, range.coachId, range.date).some(cut => minuteOf(cut.start) < minuteOf(range.end) && minuteOf(cut.end) > minuteOf(range.start));
}
