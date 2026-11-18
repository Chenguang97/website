// Calendar labels, not real instants: local timezone/DST/skipped civil days must
// not change the meaning of an explicit YYYY-MM-DD. No application clock here.
const atUTCNoon = (value) => new Date(`${value}T12:00:00Z`);

export function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = atUTCNoon(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Sunday=0, matching the existing core weekdayIndex contract. Unchecked input
// retains Date's rollover/NaN semantics for the domain dayOf adapter below.
export function calendarWeekdayIndex(value) {
  return atUTCNoon(value).getUTCDay();
}

export function dayOf(value) {
  return (calendarWeekdayIndex(value) + 6) % 7;
}

// Arithmetic callers pass a valid date and integer day offset. Compatibility
// for invalid core helper arguments remains at the existing core facade.
export function addCalendarDays(value, offset) {
  const date = atUTCNoon(value);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function startOfCalendarWeek(value) {
  return addCalendarDays(value, -dayOf(value));
}

export function datesInRange(start, end) {
  const result = [];
  // Keep the existing validation order/coercion and empty invalid-range result.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return result;
  if (!isCalendarDate(start) || !isCalendarDate(end)) return result;
  for (let date = atUTCNoon(start); date.toISOString().slice(0, 10) <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    result.push(date.toISOString().slice(0, 10));
  }
  return result;
}
