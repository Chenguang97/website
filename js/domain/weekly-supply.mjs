import { dayOf, datesInRange } from './calendar-primitives.mjs';
import { isCalendarDate } from './calendar-date.mjs';
import { subtractAvailability } from './availability-ranges.mjs';
import { applyAvailabilityClosures } from './availability-closures.mjs';
import { isScheduledBooking } from './booking-status.mjs';

export function templateForDate(planning, coachId, date) {
  return (planning.templates || []).filter(row => row.coachId === coachId && typeof row.id === 'string' && row.id.length > 0 && Array.isArray(row.workWeek)
    && row.effectiveFrom <= date && (!row.effectiveUntil || row.effectiveUntil >= date))
    .reduce((selected, row) => !selected || row.effectiveFrom >= selected.effectiveFrom ? row : selected, null);
}
function sourceId(template, row, sequence = 0) {
  let hash = 0xcbf29ce484222325n;
  const identity = [template.id, row.coachId, row.date, row.start, row.end, row.location, row.note || ''];
  if (sequence) identity.push(sequence);
  const input = JSON.stringify(identity);
  for (let index = 0; index < input.length; index++) hash = BigInt.asUintN(64, (hash ^ BigInt(input.charCodeAt(index))) * 0x100000001b3n);
  return `weekly-${row.date}-${hash.toString(16).padStart(16, '0')}`;
}
export function weeklySourceDate(id) {
  const date = typeof id === 'string' && /^weekly-\d{4}-\d{2}-\d{2}-[0-9a-f]{16}$/.test(id) ? id.slice(7, 17) : null;
  return isCalendarDate(date) ? date : null;
}
// Operation-local candidates: GET inputs may be mutable/untrusted, so never
// cache by array identity here. Insertion order is the original record order.
function recordsByDate(records, coachId, start, end) {
  const days = new Map();
  for (const row of records) {
    if (row.coachId !== coachId || row.date < start || row.date > end) continue;
    if (!days.has(row.date)) days.set(row.date, []);
    days.get(row.date).push(row);
  }
  return days;
}
// Canonical rules supply only the requested days. Existing bookings remain
// immutable facts; dated exceptions are stronger than the selected template.
export function resolveWeeklySupply(slots, planning, blocked, coachId, start, end) {
  if (!(planning.templates || []).some(row => row.coachId === coachId && typeof row.id === 'string' && row.id && Array.isArray(row.workWeek))
    && !slots.some(row => row.coachId === coachId && row.weeklyTemplateId)) return slots;
  const dates = datesInRange(start, end);
  if (!dates.length) return slots;
  const result = slots.filter(row => row.coachId !== coachId || row.booked || row.date < start || row.date > end);
  const bookingIds = new Set(slots.filter(row => row.booked).map(row => row.id));
  const slotDays = recordsByDate(slots, coachId, start, end);
  const blockedDays = recordsByDate(blocked, coachId, start, end);
  const overrideDays = recordsByDate(planning.dateOverrides || [], coachId, start, end);
  for (const date of dates) {
    const day = slotDays.get(date) || [], overrides = overrideDays.get(date) || [];
    const template = templateForDate(planning, coachId, date);
    const originals = day.filter(row => !row.booked);
    if (!template) {
      // Editing context alone is not a deletion rule. Only supply with known
      // template provenance expires with that rule; legacy/single-date rows stay.
      result.push(...originals.filter(row => !row.weeklyTemplateId || explicitManualSource(planning, row)));
      continue;
    }
    const optimized = overrides.some(row => row.kind === 'optimization-basis');
    let ranges = optimized ? [] : template.workWeek.filter(row => row.weekday === dayOf(date)).map(row => ({ ...row, coachId, date, booked: false }));
    for (const explicit of originals.filter(row => optimized || !row.weeklyTemplateId)) {
      ranges = ranges.flatMap(row => subtractAvailability(row, [explicit]));
      ranges.push(explicit);
    }
    for (const override of overrides) {
      if (!['open', 'rest'].includes(override.kind)) continue;
      ranges = ranges.flatMap(row => subtractAvailability(row, [override]));
      if (override.kind === 'open' && override.location !== 'Unavailable') ranges.push({ ...override, booked: false });
    }
    const occupied = [...day.filter(isScheduledBooking), ...(blockedDays.get(date) || [])];
    ranges = applyAvailabilityClosures(ranges.flatMap(row => subtractAvailability(row, occupied)), planning);
    for (const row of ranges) {
      const prior = originals.find(item => item.start === row.start && item.end === row.end && item.location === row.location && ((item.note || '') === (row.note || '') || item.weeklyTemplateId === template.id));
      if (prior && !bookingIds.has(prior.id)) result.push(prior);
      else {
        let sequence = 0, id = sourceId(template, row);
        // Local legacy bookings used the source ID as booking identity. A
        // canceled record remains a fact; never reuse it as editable supply.
        while (bookingIds.has(id)) id = sourceId(template, row, ++sequence);
        result.push({ ...row, id, weeklyTemplateId: template.id, availabilityLocation: row.location });
      }
    }
  }
  return result;
}

// Explicitly adopting a reliable weekly pattern associates only matching open
// facts; unrelated one-off rows and every established lesson remain untouched.
function explicitManualSource(planning, row) {
  return (planning.dateOverrides || []).some(part => part.coachId === row.coachId && part.date === row.date && part.kind === 'open' && part.source === 'manual'
    && part.location === row.location && part.start <= row.start && part.end >= row.end);
}
function bindWeeklySourceRows(slots, template, planning) {
  if (!template?.workWeek) return slots;
  return slots.map(row => {
    if (row.booked || row.coachId !== template.coachId || row.date < template.effectiveFrom) return row;
    if (explicitManualSource(planning, row)) {
      if (!row.weeklyTemplateId) return row;
      const { weeklyTemplateId, ...single } = row;
      return single;
    }
    return template.workWeek.some(part => part.weekday === dayOf(row.date) && part.location === row.location && part.start <= row.start && part.end >= row.end)
      ? { ...row, weeklyTemplateId: template.id } : row;
  });
}

export function applyWeeklyTemplateLifetime(slots, planning, blocked, coachId, scope) {
  const template = templateForDate(planning, coachId, scope.start);
  if (!template) return slots;
  let result = bindWeeklySourceRows(slots, template, planning);
  for (const date of new Set(result.filter(row => row.coachId === coachId && row.date >= scope.start).map(row => row.date))) {
    result = resolveWeeklySupply(result, planning, blocked, coachId, date, date);
  }
  return result;
}
