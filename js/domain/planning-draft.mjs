import { templateForDate } from './weekly-supply.mjs';
import { looseMinuteOf as minutesFromTime } from "./calendar-primitives.mjs";
import { weekdayOf } from "./availability-timetable.mjs";

export function recordDateOverride(planning, createId, coachId, date, start, end, location, source = "manual", note = "") {
  const from = minutesFromTime(start), until = minutesFromTime(end);
  const retained = planning.dateOverrides.flatMap((item) => {
    if (item.kind === "availability-closure" || item.kind === "optimization-basis" || item.kind === "lunch-policy" || item.coachId !== coachId || item.date !== date || minutesFromTime(item.end) <= from || minutesFromTime(item.start) >= until) return [item];
    return [minutesFromTime(item.start) < from ? { ...item, end: start } : null, minutesFromTime(item.end) > until ? { ...item, start: end } : null].filter(Boolean).map((part, index) => index && item.reopensClosureIds ? { ...part, id: createId() } : part);
  });
  const reopensClosureIds = location === "Unavailable" ? [] : planning.dateOverrides.filter(item => item.kind === "availability-closure" && item.coachId === coachId
    && (item.date === date || item.recurrence === "weekly-from" && item.date <= date && weekdayOf(item.date) === weekdayOf(date))
    && minutesFromTime(item.start) < until && minutesFromTime(item.end) > from).map(item => item.id);
  planning.dateOverrides = [...retained, { ...(reopensClosureIds.length ? { reopensClosureIds } : {}), id: createId(), coachId, date, start, end, location, source, ...(note ? { note } : {}), kind: location === "Unavailable" ? "rest" : "open" }];
}

export function setWeeklyTemplate(planning, { createId, addDaysIso }, coachId, workWeek, scope) {
  replaceScopedTemplate(planning, createId, addDaysIso, coachId, scope, { workWeek });
  planning.dateOverrides = planning.dateOverrides.map((item) => item.coachId === coachId && item.kind === "optimization-basis" && item.date >= scope.start && (!scope.end || item.date <= scope.end)
    ? { ...item, ranges: workWeek.filter((range) => range.weekday === weekdayOf(item.date)).map(({ start, end, location }) => ({ start, end, location })) }
    : item);
}
function replaceScopedTemplate(planning, createId, addDaysIso, coachId, scope, value) {
  const retained = planning.templates.flatMap((item) => {
    if (item.coachId !== coachId || (scope.end && item.effectiveFrom > scope.end) || (item.effectiveUntil && item.effectiveUntil < scope.start)) return [item];
    return [item.effectiveFrom < scope.start ? { ...item, effectiveUntil: addDaysIso(scope.start, -1) } : null,
      scope.end && (!item.effectiveUntil || item.effectiveUntil > scope.end) ? { ...item, id: createId(), effectiveFrom: addDaysIso(scope.end, 1) } : null].filter(Boolean);
  });
  planning.templates = [...retained, { id: createId(), coachId, effectiveFrom: scope.start, effectiveUntil: scope.end, ...value }];
}

// Changing a rule's lifetime is different from a bounded range edit: there is
// no automatic right-hand tail after an explicitly chosen expiry.
export function setWeeklyTemplateLifetime(planning, { createId, addDaysIso }, coachId, workWeek, scope, previousScope) {
  const target = planning.templates.find(row => row.coachId === coachId && row.workWeek
    && row.effectiveFrom === previousScope?.start && (row.effectiveUntil || null) === previousScope?.end) || templateForDate(planning, coachId, scope.start);
  planning.templates = planning.templates.flatMap(row => row !== target ? [row] : row.effectiveFrom < scope.start
    ? [{ ...row, id: createId(), effectiveUntil: addDaysIso(scope.start, -1) }] : []);
  const template = { ...target, id: target?.id || createId(), coachId, effectiveFrom: scope.start, effectiveUntil: scope.end, workWeek };
  planning.templates.push(template);
  return template;
}
