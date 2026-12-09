import { availabilityOperationScope } from './availability-scope.mjs';
import { minuteOf, timeOf, datesInRange } from './calendar-primitives.mjs';
import { patchWeeklyAvailability, weekdayOf, underlyingAvailabilityTimetable } from './availability-timetable.mjs';
import { availabilityRangesOverlap as overlaps, subtractAvailability } from './availability-ranges.mjs';
export function shiftOpenRange(range, date, start) {
  const end = start + minuteOf(range.end) - minuteOf(range.start);
  return { date, start: timeOf(start), end: timeOf(end), location: range.location };
}
export function expandOpenAvailabilityRanges(ranges, scope, today) {
  return ranges.flatMap(range => scope.mode === 'weekly'
    ? datesInRange(scope.start, scope.end).filter(date => date >= today && weekdayOf(date) === weekdayOf(range.date)).map(date => ({ ...range, date }))
    : [{ ...range }]);
}
export function planOpenAvailabilityChange({ removals = [], additions = [], scope, slots, planning, blocked, week, coachId, today, locations, preserveProtected = false, underlying = [], replacements = [], replaceManual = false }) {
  const fail = (error) => ({ error });
  scope = availabilityOperationScope(scope, [...removals, ...additions, ...replacements]);
  if (!scope) return fail('请选择有效编辑范围，单次安排必须有结束日期。');
  const owned = slots.filter((slot) => slot.coachId === coachId);
  const locks = planning.locks.filter((lock) => lock.coachId === coachId);
  const exceptions = [...blocked, ...planning.blocks.filter((item) => item.kind !== "open")].filter((item) => item.coachId === coachId);
  const weekly = scope.mode === 'weekly';
  for (const range of [...removals, ...additions, ...replacements]) {
    if (!datesInRange(range.date, range.date).length || range.date < today || !Number.isInteger(minuteOf(range.start)) || minuteOf(range.start) < 0 || minuteOf(range.start) >= 1440 || !Number.isInteger(minuteOf(range.end)) || minuteOf(range.end) > 1440 || minuteOf(range.end) <= minuteOf(range.start)) return fail('请选择未来有效日期和准确的起止时间，结束时间需晚于开始时间，且不能跨越午夜。');
    if (range.location && !locations.includes(range.location)) return fail('请选择有效的授课地点。');
    if (!scope.start || range.date < scope.start || !scope.end || scope.end < range.date) return fail('所选日期不在开始、结束日期范围内，请先调整日期范围。');
  }
  const supply = underlyingAvailabilityTimetable(slots, planning, blocked, coachId, today, scope.end > today ? scope.end : today);
  for (const range of removals) {
    if (!weekly && subtractAvailability(range, supply.filter((item) => item.location === range.location)).length) return fail('开放安排已变化，请重新选中时段。');
    if (weekly && !week.some((rule) => rule.weekday === weekdayOf(range.date) && rule.location === range.location && rule.start <= range.start && rule.end >= range.end)) return fail('该时段属于单日特殊安排，请切换到「指定日期」后操作。');
  }
  const expand = range => expandOpenAvailabilityRanges([range], scope, today);
  const overrides = weekly && !replaceManual ? planning.dateOverrides.filter((item) => item.coachId === coachId && item.source === 'manual') : [];
  let removed = [...removals, ...replacements].flatMap(expand).flatMap((range) => subtractAvailability(range, overrides));
  let added = additions.flatMap(expand).flatMap((range) => subtractAvailability(range, overrides));
  if (!preserveProtected && [...removed, ...added].some((range) => [...locks, ...exceptions].some((block) => overlaps(range, block)))) return fail('目标或原时段包含锁定、休息或不可用安排，未做修改。');
  if (preserveProtected) {
    removed = removed.flatMap((range) => subtractAvailability(range, [...locks, ...exceptions]));
    added = added.flatMap((range) => subtractAvailability(range, [...locks, ...exceptions]));
  }
  const remaining = supply.flatMap((range) => subtractAvailability(range, [...removed, ...(preserveProtected ? owned.filter((slot) => slot.booked) : [])]));
  for (let index = 0; index < added.length; index++) {
    const range = added[index];
    if ([...remaining, ...added.slice(0, index)].some((slot) => overlaps(range, slot))) return fail(`${range.date} ${range.start}–${range.end} 与已有开放安排冲突，请选择「替换目标范围」；尚未修改。`);
  }
  let updatedWeek = week;
  if (weekly) {
    for (const range of [...removals, ...replacements]) updatedWeek = patchWeeklyAvailability(updatedWeek, weekdayOf(range.date), range.start, range.end);
    for (const range of additions) {
      if (updatedWeek.some((rule) => rule.weekday === weekdayOf(range.date) && rule.start < range.end && rule.end > range.start)) return fail('目标位置与已有每周开放规则冲突，未覆盖任何安排。');
      updatedWeek = patchWeeklyAvailability(updatedWeek, weekdayOf(range.date), range.start, range.end, range.location, range.note);
    }
  }
  // Reveal the earlier draft layer only where it was actually covered by a moved block.
  const restored = underlying.flatMap(expand).flatMap((range) => subtractAvailability(range, [...remaining, ...added, ...locks, ...exceptions, ...overrides]));
  if (weekly) for (const range of restored) updatedWeek = patchWeeklyAvailability(updatedWeek, weekdayOf(range.date), range.start, range.end, range.location, range.note);
  return { removed, added: [...added, ...restored], week: updatedWeek };
}

// Keep gaps and each venue relative to the selected envelope, without rounding.
export function selectOpenRange(ranges, date, start, end) {
  const parts = ranges.filter((range) => range.date === date && minuteOf(range.start) < end && minuteOf(range.end) > start).map((range) => ({ ...range, start: timeOf(Math.max(start, minuteOf(range.start))), end: timeOf(Math.min(end, minuteOf(range.end))) }));
  return { kind: 'range', date, start: parts.length ? timeOf(Math.max(start, Math.min(...parts.map((part) => minuteOf(part.start))))) : timeOf(start), end: parts.length ? timeOf(Math.min(end, Math.max(...parts.map((part) => minuteOf(part.end))))) : timeOf(end), ranges: parts };
}
export function shiftOpenSelection(selection, date, start) {
  const offset = start - minuteOf(selection.start);
  return { ...selection, date, start: timeOf(start), end: timeOf(minuteOf(selection.end) + offset), ranges: selection.ranges.map((range) => shiftOpenRange(range, date, minuteOf(range.start) + offset)) };
}
