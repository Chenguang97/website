import { planOpenAvailabilityChange, expandOpenAvailabilityRanges } from './open-availability-operations.mjs';
import { buildOpenAvailabilityCandidate } from './availability-candidates.mjs';
import { weeklyAvailabilityTimetable } from './availability-timetable.mjs';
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
  if (!ranges.length) return fail('empty', '选区内没有可复制的开放时段。');
  const ordered = selections.slice().sort((a, b) => a.date.localeCompare(b.date) || minuteOf(a.start) - minuteOf(b.start));
  return { ok: true, clipboard: copy({ version: 1, anchor: { date: ordered[0].date, start: ordered[0].start }, ranges }) };
}

export function buildCalendarAvailabilityEdit({ slots, planning, blocked, model, coachId, command, today, currentMinute = 0, locations, lesson, createId }) {
  if (!command || !['draw', 'paste', 'delete'].includes(command.kind)) return fail('invalid', '日历操作无效。');
  let ranges = command.ranges;
  if (command.kind === 'paste') {
    const clip = command.clipboard, target = command.target;
    if (clip?.version !== 1 || !validSelections(clip.ranges) || !isCalendarDate(clip.anchor?.date) || !Number.isFinite(minuteOf(clip.anchor?.start)) || !isCalendarDate(target?.date) || !Number.isFinite(minuteOf(target?.start))) return fail('clipboard', '剪贴内容或粘贴目标无效。');
    const days = dayDifference(clip.anchor.date, target.date), offset = minuteOf(target.start) - minuteOf(clip.anchor.start);
    ranges = clip.ranges.map(row => ({ ...copy(row), date: addCalendarDays(row.date, days), start: timeOf(minuteOf(row.start) + offset), end: timeOf(minuteOf(row.end) + offset) }));
  }
  if (!validSelections(ranges)) return fail('invalid', '请选择有效日期及分钟范围，结束不能跨越午夜。');
  if (ranges.some(row => row.date < today || row.date === today && minuteOf(row.start) < currentMinute)) return fail('past', '不能修改已经开始或过去的时间，请选择未来范围。');
  if (command.kind === 'delete' && !['once', 'weekly-from'].includes(command.mode)) return fail('scope', '请明确选择仅本次或从所选日期起对应每周段。');
  const own = slots.filter(row => row.coachId === coachId);
  const protectedRanges = [...blocked, ...planning.locks, ...planning.blocks.filter(row => row.kind !== 'open')].filter(row => row.coachId === coachId);
  if (command.kind !== 'delete') {
    if (ranges.some(row => !locations.includes(row.location) || row.note !== undefined && typeof row.note !== 'string')) return fail('location', '请选择有效地点及文字备注。');
    if (!command.scope && ranges.some(row => protectedRanges.some(item => intersects(row, item)))) return fail('protected', '目标与锁定、休息或不可预约占用冲突，未修改任何时段。');
    if (command.kind === 'paste' && ranges.some((row, index) => own.some(item => (!item.booked || isActiveBooking(item)) && intersects(row, item)) || ranges.slice(0, index).some(item => intersects(row, item)))) return fail('conflict', '粘贴目标与已有安排重叠，整次粘贴已拒绝。');
  }
  if (!command.scope && command.kind === 'draw' && ranges.every(range => !own.some(row => isActiveBooking(row) && intersects(row, range))
    && !subtractAvailability(range, own.filter(row => !row.booked && row.location === range.location && (range.note === undefined || (row.note || '') === range.note))).length)) return { ok: true, unchanged: true };
  if (command.kind !== 'delete' && command.scope) {
    const scope = command.scope;
    if (!['weekly', 'dates'].includes(scope.mode) || !isCalendarDate(scope.start) || !isCalendarDate(scope.end) || scope.start > scope.end) return fail('scope', '请检查当前编辑范围。');
    const expanded = expandOpenAvailabilityRanges(ranges, scope, today);
    if (command.kind === 'paste' && expanded.some((range, index) => range.date === today && minuteOf(range.start) < currentMinute
      || own.some(row => (!row.booked || isActiveBooking(row)) && intersects(range, row))
      || protectedRanges.some(row => intersects(range, row))
      || planning.dateOverrides.some(row => row.coachId === coachId && row.source === 'manual' && intersects(range, row))
      || expanded.slice(0, index).some(row => intersects(range, row)))) return fail('conflict', '粘贴展开后的目标与已有安排冲突，整次粘贴已拒绝。');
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
    const visible = [...own.filter(row => !row.booked), ...own.filter(isActiveBooking).flatMap(row => (row.consumedAvailabilitySlots?.length ? row.consumedAvailabilitySlots : [row]).map(source => ({ ...source, date: row.date })))];
    const useful = ranges.filter(range => {
      const previousIndex = planning.dateOverrides.findLastIndex(row => row.kind === 'availability-closure' && row.coachId === coachId && row.date === range.date && row.start === range.start && row.end === range.end && row.recurrence === command.mode);
      if (previousIndex >= 0 && !planning.dateOverrides.some(row => row.kind === 'open' && row.reopensClosureIds?.includes(planning.dateOverrides[previousIndex].id))) return false;
      return visible.some(row => (command.mode === 'once' ? row.date === range.date : row.date >= range.date && dayOf(row.date) === dayOf(range.date)) && minuteOf(row.start) < minuteOf(range.end) && minuteOf(row.end) > minuteOf(range.start))
      || command.mode === 'weekly-from' && planning.templates.some(template => template.coachId === coachId && (!template.effectiveUntil || template.effectiveUntil >= range.date) && template.workWeek?.some(row => row.weekday === dayOf(range.date) && minuteOf(row.start) < minuteOf(range.end) && minuteOf(row.end) > minuteOf(range.start)));
    });
    if (!useful.length) return fail('empty', '选区内没有可删除的开放供给。');
    for (const range of useful) nextPlanning.dateOverrides.push({ id: createId(), coachId, date: range.date, start: range.start, end: range.end, kind: 'availability-closure', source: 'calendar', location: 'Unavailable', recurrence: command.mode });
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
