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

// Remember explicit weekly editor choices separately from the active mode.
// This metadata transition never creates templates or changes dated supply.
export function readRememberedWeeklyScope(planning, coachId) {
  const memories = planning?.weeklyEditingScopes;
  if (!memories || !Object.hasOwn(memories, coachId)) return null;
  const scope = normalizeAvailabilityScope(memories[coachId]);
  return scope?.mode === 'weekly' ? scope : null;
}

export function withAvailabilityEditingScope(planning, coachId, input, { weeklyEditingScope } = {}) {
  const scope = normalizeAvailabilityScope(input);
  if (!scope || typeof coachId !== 'string' || !coachId) throw new TypeError('Invalid availability editing scope');
  const supplied = weeklyEditingScope === undefined ? null : normalizeAvailabilityScope(weeklyEditingScope);
  if (weeklyEditingScope !== undefined && (supplied?.mode !== 'weekly'
      || scope.mode === 'weekly' && JSON.stringify(supplied) !== JSON.stringify(scope))) throw new TypeError('Invalid remembered weekly scope');
  const current = Object.hasOwn(planning.editingScopes || {}, coachId)
    ? normalizeAvailabilityScope(planning.editingScopes[coachId]) : null;
  const remembered = scope.mode === 'weekly' ? scope : supplied || (current?.mode === 'weekly' ? current : null);
  return {
    ...planning,
    editingScopes: { ...planning.editingScopes, [coachId]: scope },
    ...(remembered ? { weeklyEditingScopes: { ...planning.weeklyEditingScopes, [coachId]: { ...remembered } } } : {}),
  };
}
