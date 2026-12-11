import { resolveWeeklySupply } from './weekly-supply.mjs';
import { normalizeAvailabilityScope, availabilityOperationScope } from './availability-scope.mjs';
import { planOpenAvailabilityChange, expandOpenAvailabilityRanges } from './open-availability-operations.mjs';
import { buildOpenAvailabilityCandidate } from './availability-candidates.mjs';
import { weeklyAvailabilityTimetable, underlyingAvailabilityTimetable } from './availability-timetable.mjs';
import { createAvailabilitySlot } from './availability-slot.mjs';
import { minuteOf, timeOf, dayOf } from './calendar-primitives.mjs';
import { isCalendarDate, addCalendarDays } from './calendar-date.mjs';
import { subtractAvailability } from './availability-ranges.mjs';
import { applyAvailabilityClosures } from './availability-closures.mjs';
import { recordDateOverride } from './planning-draft.mjs';
import { recordAvailabilityPlan, constrainAvailabilityModel } from './availability-provenance.mjs';
import { slotSort, isActiveBooking } from './scheduling.mjs';
const copy = value => JSON.parse(JSON.stringify(value));
const fail = (reason, message) => ({ ok: false, reason, message });
const intersects = (a, b) => a.date === b.date && minuteOf(a.start) < minuteOf(b.end) && minuteOf(a.end) > minuteOf(b.start);
const valid = row => isCalendarDate(row?.date) && minuteOf(row.start) >= 0 && minuteOf(row.start) < 1440 && minuteOf(row.end) > minuteOf(row.start) && minuteOf(row.end) <= 1440;
const validSelections = ranges => Array.isArray(ranges) && ranges.length > 0 && ranges.length <= 1000 && ranges.every(valid);
const dayDifference = (from, until) => (Date.parse(`${until}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;

export function copyAvailabilitySelection(slots, coachId, selections, constraints = []) {
  if (!validSelections(selections)) return fail('invalid', '请选择有效日期及分钟范围，不能跨越午夜。');
  const ranges = [];
  for (const slot of slots) {
    if (slot.coachId !== coachId || slot.booked) continue;
    for (const selected of selections) if (intersects(slot, selected)) {
      const range = { date: slot.date, location: slot.location, ...(slot.note !== undefined ? { note: slot.note } : {}), start: timeOf(Math.max(minuteOf(slot.start), minuteOf(selected.start))), end: timeOf(Math.min(minuteOf(slot.end), minuteOf(selected.end))) };
      // Overlapping selection rectangles must not duplicate copied supply.
      ranges.push(...subtractAvailability(range, [...ranges, ...constraints.filter(row => row.coachId === coachId)]));
    }
  }
  const ordered = selections.slice().sort((a, b) => a.date.localeCompare(b.date) || minuteOf(a.start) - minuteOf(b.start));
  return { ok: true, clipboard: copy({ version: 2, anchor: { date: ordered[0].date, start: ordered[0].start }, footprint: selectionUnion(selections), ranges }) };
}

export function buildCalendarAvailabilityEdit({ slots, planning, blocked, model, coachId, command, today, currentMinute = 0, locations, lesson, createId }) {
  if (!command || !['draw', 'paste', 'delete'].includes(command.kind)) return fail('invalid', '日历操作无效。');
  if (command.kind === 'paste') return buildPasteCandidate({ slots, planning, blocked, model, coachId, command, today, currentMinute, locations, lesson, createId });
  const ranges = command.ranges;
  if (!validSelections(ranges)) return fail('invalid', '请选择有效日期及分钟范围，结束不能跨越午夜。');
  if (ranges.some(row => row.date < today || row.date === today && minuteOf(row.start) < currentMinute)) return fail('past', '不能修改已经开始或过去的时间，请选择未来范围。');
  if (command.kind === 'delete' && !['once', 'weekly-from'].includes(command.mode)) return fail('scope', '请明确选择仅本次或从所选日期起对应每周段。');
  if (command.kind === 'delete' && command.scope) {
    const scope = normalizeAvailabilityScope(command.scope);
    if (!scope || scope.mode !== 'weekly' || command.mode !== 'weekly-from' || ranges.some(row => row.date < scope.start || scope.end !== null && row.date > scope.end)) return fail('scope', '所选日期不在当前每周有效范围内。');
  }
  const own = slots.filter(row => row.coachId === coachId);
  const protectedRanges = [...blocked, ...planning.locks, ...planning.blocks.filter(row => row.kind !== 'open')].filter(row => row.coachId === coachId);
  if (command.kind !== 'delete') {
    if (ranges.some(row => !locations.includes(row.location) || row.note !== undefined && typeof row.note !== 'string')) return fail('location', '请选择有效地点及文字备注。');
    if (!command.scope && ranges.some(row => protectedRanges.some(item => intersects(row, item)))) return fail('protected', '目标与锁定、休息或不可预约占用冲突，未修改任何时段。');
  }
  if (!command.scope && command.kind === 'draw' && ranges.every(range => !own.some(row => isActiveBooking(row) && intersects(row, range))
    && !subtractAvailability(range, own.filter(row => !row.booked && row.location === range.location && (range.note === undefined || (row.note || '') === range.note))).length)) return { ok: true, unchanged: true };
  if (command.kind !== 'delete' && command.scope) {
    const scope = command.scope;
    if (!normalizeAvailabilityScope(scope) || !availabilityOperationScope(scope, ranges)) return fail('scope', '请检查当前编辑范围。');
    const past = currentMinute > 0 ? [{ coachId, date: today, start: '00:00', end: timeOf(Math.min(currentMinute, 1440)) }] : [];
    const plan = planOpenAvailabilityChange({ additions: ranges, replacements: command.kind === 'draw' ? ranges : [],
      removals: [], scope, slots, planning, blocked: [...blocked, ...past], week: weeklyAvailabilityTimetable(slots, planning, coachId, scope.start),
      coachId, today, locations, preserveProtected: command.kind === 'draw' });
    if (plan.error) return fail('invalid', plan.error);
    if (!plan.added.length && !plan.removed.length) return fail('empty', '该范围没有可修改的开放时段，特殊安排和锁定部分保持不变。');
    const candidate = buildOpenAvailabilityCandidate({ slots, planning, model, coachId, plan, scope, lesson, createId, addDays: addCalendarDays });
    const nextSlots = applyAvailabilityClosures(candidate.slots, candidate.planning);
    return { ...candidate, availabilityModel: constrainAvailabilityModel(candidate.availabilityModel, candidate.planning), ok: true, slots: nextSlots,
      addedIds: nextSlots.filter(row => !row.booked && row.coachId === coachId && !slots.includes(row)).map(row => row.id),
      removedIds: own.filter(row => !row.booked && !nextSlots.includes(row)).map(row => row.id) };
  }
  const nextPlanning = { ...planning, dateOverrides: planning.dateOverrides.slice() };
  const cuts = [], additions = [];
  if (command.kind === 'delete') {
    const selectedSupply = [...new Set(ranges.map(row => row.date))].flatMap(date => resolveWeeklySupply(slots, planning, blocked, coachId, date, date).filter(row => row.coachId === coachId && row.date === date && !row.booked));
    const visible = [...own.filter(row => !row.booked), ...selectedSupply, ...own.filter(isActiveBooking).flatMap(row => (row.consumedAvailabilitySlots?.length ? row.consumedAvailabilitySlots : [row]).map(source => ({ ...source, date: row.date })))];
    const useful = ranges.filter(range => {
      const previousIndex = planning.dateOverrides.findLastIndex(row => row.kind === 'availability-closure' && row.coachId === coachId && row.date === range.date && row.start === range.start && row.end === range.end && row.recurrence === command.mode
        && (!row.effectiveUntil || command.scope?.end && row.effectiveUntil >= command.scope.end));
      if (previousIndex >= 0 && !planning.dateOverrides.some(row => row.kind === 'open' && row.reopensClosureIds?.includes(planning.dateOverrides[previousIndex].id))) return false;
      return visible.some(row => (command.mode === 'once' ? row.date === range.date : row.date >= range.date && (!command.scope?.end || row.date <= command.scope.end) && dayOf(row.date) === dayOf(range.date)) && minuteOf(row.start) < minuteOf(range.end) && minuteOf(row.end) > minuteOf(range.start))
      || command.mode === 'weekly-from' && planning.templates.some(template => template.coachId === coachId && (!template.effectiveUntil || template.effectiveUntil >= range.date) && (!command.scope?.end || template.effectiveFrom <= command.scope.end) && template.workWeek?.some(row => row.weekday === dayOf(range.date) && minuteOf(row.start) < minuteOf(range.end) && minuteOf(row.end) > minuteOf(range.start)));
    });
    if (!useful.length) return fail('empty', '选区内没有可删除的开放供给。');
    for (const range of useful) nextPlanning.dateOverrides.push({ id: createId(), coachId, date: range.date, start: range.start, end: range.end, kind: 'availability-closure', source: 'calendar', location: 'Unavailable', recurrence: command.mode, ...(command.mode === 'weekly-from' && command.scope?.end ? { effectiveUntil: command.scope.end } : {}) });
  } else {
    for (const range of ranges) {
      cuts.push({ ...range, coachId });
      recordDateOverride(nextPlanning, createId, coachId, range.date, range.start, range.end, range.location, 'manual', range.note || '');
      const { id, student, consumedAvailabilitySlots, cancellation, cancelledAt, cancelledBy, bookedAt, status, version, specialRequestId, studentUserId, ...metadata } = range;
      const raw = { ...copy(metadata), ...createAvailabilitySlot({ id: createId(), coachId, date: range.date, start: range.start, end: range.end, location: range.location, note: range.note || '', lesson }) };
      // A draw may cover a lesson visually, but never edits/duplicates its facts.
      additions.push(...subtractAvailability(raw, own.filter(isActiveBooking)).map((part, index) => index ? { ...part, id: createId() } : part));
    }
  }
  const open = own.filter(row => !row.booked).flatMap(row => command.kind === 'delete' ? [row] : subtractAvailability(row, cuts).map(part => part === row ? row : { ...part, id: createId() }));
  const nextSlots = applyAvailabilityClosures([...slots.filter(row => row.coachId !== coachId || row.booked), ...open, ...additions], nextPlanning).sort(slotSort);
  const removed = own.filter(row => !row.booked && !nextSlots.includes(row));
  const added = nextSlots.filter(row => row.coachId === coachId && !row.booked && !slots.includes(row));
  let nextModel = recordAvailabilityPlan(model, { id: createId(), removed, added, sourceRemovals: removed, provenance: { kind: 'calendar-edit', coachId, action: command.kind } });
  nextModel = constrainAvailabilityModel(nextModel, nextPlanning);
  return { ok: true, slots: nextSlots, planning: nextPlanning, availabilityModel: nextModel, addedIds: added.map(row => row.id), removedIds: removed.map(row => row.id) };
}

// A selection is a union, not its bounding box: unselected holes/dates remain.
function selectionUnion(selections) {
  const result = [];
  for (const { date, start, end } of selections) result.push(...subtractAvailability({ date, start, end }, result));
  return result.sort((a, b) => a.date.localeCompare(b.date) || minuteOf(a.start) - minuteOf(b.start));
}
function buildPasteCandidate({ slots, planning, blocked, model, coachId, command, today, currentMinute, locations, lesson, createId }) {
  const clip = command.clipboard, target = command.target;
  const footprint = clip?.version === 2 ? clip.footprint : clip?.version === 1 ? clip.ranges : null;
  if (!validSelections(footprint) || !Array.isArray(clip?.ranges) || clip.ranges.length > 1000 || !clip.ranges.every(valid)
    || !isCalendarDate(clip.anchor?.date) || !(minuteOf(clip.anchor?.start) >= 0 && minuteOf(clip.anchor.start) < 1440)
    || !isCalendarDate(target?.date) || !(minuteOf(target.start) >= 0 && minuteOf(target.start) < 1440)) return fail('clipboard', '剪贴选区或粘贴目标无效。');
  if (clip.ranges.some((row, index) => subtractAvailability(row, footprint).length || clip.ranges.slice(0, index).some(part => intersects(row, part)))) return fail('clipboard', '剪贴内容不在选区内或相互重叠。');
  const days = dayDifference(clip.anchor.date, target.date), offset = minuteOf(target.start) - minuteOf(clip.anchor.start);
  const shift = row => ({ ...copy(row), date: addCalendarDays(row.date, days), start: timeOf(minuteOf(row.start) + offset), end: timeOf(minuteOf(row.end) + offset) });
  const replacements = selectionUnion(footprint).map(shift), additions = clip.ranges.map(shift);
  if (!validSelections(replacements) || !additions.every(valid)) return fail('invalid', '粘贴目标超出当天，不能跨越午夜。');
  if (replacements.some(row => row.date < today || row.date === today && minuteOf(row.start) < currentMinute)) return fail('past', '不能替换已经开始或过去的时间。');
  if (additions.some(row => !locations.includes(row.location) || row.note !== undefined && typeof row.note !== 'string')) return fail('location', '请选择有效地点及文字备注。');
  const scope = command.scope || { mode: 'dates', start: replacements[0].date, end: replacements.at(-1).date };
  if (!normalizeAvailabilityScope(scope) || !availabilityOperationScope(scope, replacements)) return fail('scope', '请检查当前编辑范围。');
  const operationScope = availabilityOperationScope(scope, replacements);
  const expanded = expandOpenAvailabilityRanges(replacements, operationScope, today);
  const protectedRanges = [...blocked, ...planning.locks, ...planning.blocks.filter(row => row.kind !== 'open'), ...planning.dateOverrides.filter(row => row.kind === 'rest')].filter(row => row.coachId === coachId);
  if (expanded.some(row => row.date === today && minuteOf(row.start) < currentMinute)) return fail('past', '粘贴展开范围包含已经开始的时间，未修改任何安排。');
  if (expanded.some(row => protectedRanges.some(part => intersects(row, part)))) return fail('protected', '替换选区包含锁定、休息或不可预约占用，未修改任何安排。');
  const plan = planOpenAvailabilityChange({ additions, replacements, scope, slots, planning, blocked, coachId, today, locations,
    week: weeklyAvailabilityTimetable(slots, planning, coachId, scope.start), replaceManual: true });
  if (plan.error) return fail('invalid', plan.error);
  // Per-occurrence masks keep blanks persistent and the weekly scope bounded.
  // They never become a required rest and cannot cancel/modify a lesson.
  const masks = selectionUnion(plan.removed);
  const existingMask = range => planning.dateOverrides.find(row => row.coachId === coachId && row.kind === 'availability-closure' && row.purpose === 'paste'
    && row.recurrence === 'once' && row.date === range.date && row.start === range.start && row.end === range.end);
  const semanticRanges = rows => {
    const ordered = rows.map(({ date, start, end, location, note }) => ({ date, start, end, location, note: note || '' }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.location.localeCompare(b.location) || a.note.localeCompare(b.note) || minuteOf(a.start) - minuteOf(b.start));
    const merged = [];
    for (const row of ordered) {
      const last = merged.at(-1);
      if (last && last.date === row.date && last.location === row.location && last.note === row.note && last.end === row.start) last.end = row.end;
      else merged.push(row);
    }
    return JSON.stringify(merged);
  };
  const currentSupply = underlyingAvailabilityTimetable(slots, planning, blocked, coachId, operationScope.start, operationScope.end)
    .flatMap(row => masks.filter(mask => intersects(row, mask)).map(mask => ({ ...row, start: timeOf(Math.max(minuteOf(row.start), minuteOf(mask.start))), end: timeOf(Math.min(minuteOf(row.end), minuteOf(mask.end))) })));
  const templateUnchanged = scope.mode !== 'weekly' || semanticRanges(plan.week.map(row => ({ ...row, date: String(row.weekday) })))
    === semanticRanges(weeklyAvailabilityTimetable(slots, planning, coachId, scope.start).map(row => ({ ...row, date: String(row.weekday) })));
  if (masks.every(existingMask) && templateUnchanged && semanticRanges(currentSupply) === semanticRanges(plan.added)) return { ok: true, unchanged: true };
  const closedPlanning = { ...planning, dateOverrides: [...planning.dateOverrides, ...masks.filter(row => !existingMask(row)).map(row => ({ ...row,
    id: createId(), coachId, kind: 'availability-closure', source: 'calendar', location: 'Unavailable', recurrence: 'once', purpose: 'paste' }))] };
  const candidate = buildOpenAvailabilityCandidate({ slots: applyAvailabilityClosures(slots, closedPlanning), planning: closedPlanning,
    model, coachId, plan, scope, lesson, createId, addDays: addCalendarDays, supplyReplacement: true });
  const nextSlots = applyAvailabilityClosures(candidate.slots, candidate.planning);
  return { ...candidate, ok: true, slots: nextSlots, availabilityModel: constrainAvailabilityModel(candidate.availabilityModel, candidate.planning),
    addedIds: nextSlots.filter(row => row.coachId === coachId && !row.booked && !slots.includes(row)).map(row => row.id),
    removedIds: slots.filter(row => row.coachId === coachId && !row.booked && !nextSlots.includes(row)).map(row => row.id) };
}
