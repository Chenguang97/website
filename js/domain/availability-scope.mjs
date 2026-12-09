import { isCalendarDate, addCalendarDays, startOfCalendarWeek } from './calendar-date.mjs';

export function normalizeAvailabilityScope(value) {
  if (!value || !['weekly', 'dates'].includes(value.mode) || !isCalendarDate(value.start)
    || value.end !== null && !isCalendarDate(value.end) || value.mode === 'dates' && value.end === null
    || value.end !== null && value.end < value.start) return null;
  return { mode: value.mode, start: value.start, end: value.end };
}
// An execution window is a finite calculation request, never a rule expiry.
export function availabilityOperationScope(scope, ranges) {
  const normalized = normalizeAvailabilityScope(scope);
  if (!normalized) return null;
  if (normalized.end !== null) return normalized;
  const dates = ranges.map(row => row.date).sort();
  const firstWeek = dates.length ? startOfCalendarWeek(dates[0]) : null;
  const window = scope.window || { start: firstWeek && firstWeek > normalized.start ? firstWeek : normalized.start, end: dates.length ? addCalendarDays(startOfCalendarWeek(dates.at(-1)), 6) : null };
  if (!isCalendarDate(window?.start) || !isCalendarDate(window?.end) || window.end < window.start || window.start < normalized.start) return null;
  return { mode: 'weekly', start: window.start, end: window.end };
}
