import { coachElements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { todayIso, addDaysIso, startOfWeekIso } from "../../core/utils-data.js";
import { getCoachWeeklyAvailability, getCoachUnderlyingAvailability } from "../../core/scheduling-rules.js";
import { dateForWeekday, weekdayOf } from "../../domain/availability-timetable.mjs";
import { getPlanningScope } from "./planner-state.js";
export function workTimeDays() {
  const scope = getPlanningScope();
  if (scope.mode === 'dates') return availabilityWeekDays();
  if (!scope.start) return [];
  const week = getCoachWeeklyAvailability(currentCoachId, scope.start);
  return Array.from({ length: 7 }, (_, weekday) => ({ key: String(weekday), weekday, date: dateForWeekday(scope.start > todayIso() ? scope.start : todayIso(), weekday), label: `周${'一二三四五六日'[weekday]}`, ranges: week.filter((range) => range.weekday === weekday) }));
}

// Both overview and calendar display the same dated draft, including exceptions.
export function availabilityWeekDays() {
  const start = startOfWeekIso(coachElements.calendarWeekStart.value || todayIso());
  const ranges = getCoachUnderlyingAvailability(currentCoachId, start, addDaysIso(start, 6));
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDaysIso(start, index);
    return { key: date, date, label: `周${'一二三四五六日'[index]}`, ranges: ranges.filter((range) => range.date === date) };
  });
}

// Resolve the business target before the dialog takes ownership of its local inputs.
export function resolveWorkTimeTarget(dayKey, rangeIndex, calendarRange = null, overviewDay = null) {
  let day = overviewDay;
  if (!day) {
    day = calendarRange
      ? { key: dayKey, date: calendarRange.date, label: calendarRange.date }
      : workTimeDays().find((item) => item.key === dayKey);
  }
  if (!day) return null;
  let range = calendarRange || (rangeIndex === undefined ? null : day.ranges[rangeIndex]);
  if (rangeIndex !== undefined && !range) return null;
  const currentScope = getPlanningScope();
  const scope = currentScope.mode === 'dates' ? Object.freeze({ mode: 'dates', start: day.date, end: day.date }) : currentScope;
  if (overviewDay && range && scope.mode === 'weekly') {
    const weeklyDay = workTimeDays().find((item) => item.weekday === weekdayOf(day.date));
    const matching = weeklyDay?.ranges.filter((rule) => (
      rule.location === range.location && rule.start < range.end && rule.end > range.start
    )) || [];
    if (matching.length === 1) range = matching[0];
  }
  return Object.freeze({
    day,
    range,
    scope,
    label: overviewDay ? `${day.date} · ${day.label}` : day.label,
  });
}
