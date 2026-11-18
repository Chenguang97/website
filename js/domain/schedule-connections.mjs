// A lesson mode is not a physical address. Keep the last physical anchor across
// online lessons; one real trip must fit a contiguous unoccupied interval.
import { minuteOf, timeOf, overlap, dayOf } from './calendar-primitives.mjs';
import { canConnect, getTravelRequirement } from './scheduling-travel.mjs';

export const isPhysicalLocation = location => Boolean(location && !['Zoom', 'Any served rink', 'Unavailable'].includes(location));
const onlineSources = ['online-preparation', 'online-class-gap'];
export const onlineBufferSource = block => onlineSources.includes(block.source) ? block.source
  : block.source === 'manual' && onlineSources.includes(block.originalSource) ? block.originalSource : null;
export const isOnlineBuffer = block => onlineBufferSource(block) !== null;
// Read-time projection only: the stored block is never changed when locking it.
export const retainOnlineBufferSource = block => isOnlineBuffer(block)
  ? { ...block, originalSource: onlineBufferSource(block) } : block;
export const isOnlineBufferFor = (block, lesson) => block.kind === 'rest' && isOnlineBuffer(block)
  && lesson.id !== undefined && block.coachId === lesson.coachId && block.date === lesson.date
  && Array.isArray(block.relatedBookingIds) && block.relatedBookingIds.includes(lesson.id);
export const onlinePreparationMinutes = config => Number(config.onlinePreparationMinutes ?? 0);
const timed = item => ({ ...item, from: Number.isFinite(item.from) ? item.from : minuteOf(item.start), until: Number.isFinite(item.until) ? item.until : minuteOf(item.end) });
// Only a complete, active, dedicated reservation can testify to preparation
// already underway. A class gap, title, unrelated rest or split fragments cannot.
export function inspectExistingPreparation({ lesson, config, rests, lessons, window = null }) {
  const start = minuteOf(lesson.start), requiredStart = start - onlinePreparationMinutes(config);
  const pauses = rests.map(timed);
  const associated = pauses.filter(block => isOnlineBufferFor(block, lesson)
    && onlineBufferSource(block) === 'online-preparation'
    && (block.locked === true || window && block.from <= window.currentMinute));
  const covering = associated.filter(block => block.from <= requiredStart && block.until >= start);
  const conflicts = block => !Number.isFinite(block.from) || !Number.isFinite(block.until)
    || block.from < 0 || block.until > 1440 || block.until <= block.from
    || lessons.map(timed).some(item => item.kind !== 'commute' && overlap(block.from, block.until, item.from, item.until))
    || pauses.some(other => other !== block && !(block.id !== undefined && other.id === block.id)
      && (other.kind === 'commute' || other.kind === 'rest' && other.source !== 'class-gap'
        && !(isOnlineBufferFor(other, lesson) && onlineBufferSource(other) === 'online-class-gap'))
      && overlap(block.from, block.until, other.from, other.until));
  return {
    block: covering.find(block => !conflicts(block)) || null,
    conflict: covering.some(conflicts),
    incomplete: associated.length > 0 && covering.length === 0,
  };
}
export function physicalCommuteAnchors(commutes) {
  return commutes.filter(item => item.kind === 'commute' && isPhysicalLocation(item.origin || item.from) && isPhysicalLocation(item.destination || item.to)).flatMap((item, index) => {
    const start = minuteOf(item.start), end = minuteOf(item.end);
    const common = { id: item.id || `commute-${index}`, kind: 'commute' };
    return [{ ...common, location: item.origin || item.from, endpoint: 'departure', from: start, until: start, start: item.start, end: item.start }, { ...common, location: item.destination || item.to, endpoint: 'arrival', from: end, until: end, start: item.end, end: item.end }];
  });
}
export function preparationPlanningWindow(config, date, notBefore = 0, currentMinute = notBefore) {
  const work = config.workDays[dayOf(date)];
  return { from: Math.max(minuteOf(work.start), notBefore), until: minuteOf(work.end), notBefore, currentMinute };
}
export function onlinePreparationWindows(lessons, config, window = null) {
  return lessons.filter(item => item.location === 'Zoom').map(timed).filter(item => !window || item.from > window.currentMinute || (window.requiredBookingId !== undefined && item.id === window.requiredBookingId)).map(item => ({
    from: Math.max(window?.from ?? 0, item.from - Math.max(Number(config.sameRinkGap || 0), onlinePreparationMinutes(config))),
    until: item.from, preparationFrom: item.from - onlinePreparationMinutes(config),
    kind: 'rest', source: onlinePreparationMinutes(config) > 0 ? 'online-preparation' : 'online-class-gap', title: onlinePreparationMinutes(config) > 0 ? '线上课前准备 / 课间休息' : '课间休息', bookingId: item.id,
  })).filter(item => item.until > item.from);
}

// A mandatory rest can also satisfy class-gap time. Preparation itself cannot
// overlap it (checked below), so materialize only the remaining buffer pieces.
export function separatePreparationFromRests(windows, rests) {
  return windows.flatMap(window => {
    let parts = [window];
    for (const rest of rests.map(timed).filter(rest => rest.kind === 'rest' && rest.source !== 'class-gap')) {
      parts = parts.flatMap(part => !overlap(part.from, part.until, rest.from, rest.until) ? [part] : [
        part.from < rest.from ? { ...part, until: rest.from } : null,
        part.until > rest.until ? { ...part, from: rest.until } : null,
      ].filter(Boolean));
    }
    return parts;
  });
}

export function onlinePreparationReservations(lessons, config, rests, window = null) {
  return separatePreparationFromRests(onlinePreparationWindows(lessons, config, window), rests);
}

export function analyzeScheduleConnections({ date, lessons, config, rests = [], estimates = [], preparationWindow = null }) {
  const ordered = lessons.map(timed).slice().sort((a, b) => a.from - b.from || Number(b.endpoint === 'arrival') - Number(a.endpoint === 'arrival') || Number(a.endpoint === 'departure') - Number(b.endpoint === 'departure'));
  const pauses = rests.map(timed);
  const classLessons = ordered.filter(item => item.kind !== "commute");
  const preparation = onlinePreparationWindows(classLessons, config, preparationWindow);
  const issues = [], connections = [];
  const issue = (code, message, items, details = {}) => issues.push({ code, message, relatedBookingIds: items.map(item => item.id).filter(Boolean), ...details });
  for (let index = 0; index < classLessons.length; index++) {
    const after = classLessons[index], before = classLessons[index - 1];
    const gap = before ? after.from - before.until : Infinity;
    if (gap < 0) {
      issue('overlap', `${before.end}–${after.start} 已有预约重叠，预约保持不动。`, [before, after]);
      continue;
    }
    const online = after.location === 'Zoom';
    const futurePreparation = !preparationWindow || after.from > preparationWindow.currentMinute || (preparationWindow.requiredBookingId !== undefined && after.id === preparationWindow.requiredBookingId);
    const prep = online && futurePreparation ? onlinePreparationMinutes(config) : 0;
    const prepStart = after.from - prep;
    const existing = prep > 0 ? inspectExistingPreparation({ lesson: after, config, rests, lessons: classLessons, window: preparationWindow }) : null;
    const outsideWindow = !existing?.block && (prepStart < (preparationWindow?.from ?? 0)
      || preparationWindow && after.from > preparationWindow.until);
    const overlappingOccupancy = pauses.some(rest => rest.source !== 'class-gap'
      && !isOnlineBufferFor(rest, after)
      && overlap(rest.kind === 'commute' ? after.from - Math.max(prep, Number(config.sameRinkGap || 0)) : prepStart,
        after.from, rest.from, rest.until));
    const prepConflict = prep > 0 && (existing.conflict || existing.incomplete || outsideWindow
      || before && before.until > prepStart || overlappingOccupancy);
    if (prepConflict) issue('online-preparation', '线上课前准备时间不足：须在 Zoom 开始前连续预留准备时间，不能与课程、通勤或必须休息重叠。', [before, after].filter(Boolean), { requiredMinutes: prep });
    if (before && (online || before.location === 'Zoom' || before.location === after.location) && gap < Number(config.sameRinkGap || 0) && !prepConflict) {
      issue('class-gap', `${before.location} ${before.end} → ${after.location} ${after.start}：课间休息少 ${Number(config.sameRinkGap) - gap} 分钟；已有预约保持不动，尚未解决。`, [before, after]);
    }
  }
  const physical = ordered.filter(item => isPhysicalLocation(item.location));
  for (let index = 1; index < physical.length; index++) {
    const before = physical[index - 1], after = physical[index];
    if (before.location === after.location || before.until > after.from) continue;
    // The two endpoints of a validated, already reserved commute are one trip.
    if (before.kind === 'commute' && after.kind === 'commute' && before.id === after.id) continue;
    const intervening = ordered.filter(item => item.location === 'Zoom' && item.from >= before.until && item.until <= after.from);
    const blocked = [...pauses, ...intervening, ...preparation];
    const connection = canConnect({ from: before.location, to: after.location, date, start: before.until, end: after.from, config, rests: blocked, estimates });
    const related = [before, ...intervening, after];
    if (connection.allowed) {
      connections.push({ ...connection, from: before.location, to: after.location, start: timeOf(connection.departure), end: timeOf(connection.departure + connection.minutes), relatedBookingIds: related.map(item => item.id).filter(Boolean) });
      continue;
    }
    let minimum = Infinity;
    for (let at = before.until; at <= after.from; at++) {
      const travel = getTravelRequirement(config, before.location, after.location, date, at, estimates);
      if (travel.known) minimum = Math.min(minimum, travel.minutes);
    }
    const missing = connection.reason === 'travel-unknown';
    const message = missing ? '缺少适用通勤时间' : after.from - before.until < minimum ? `通勤少 ${minimum - (after.from - before.until)} 分钟` : '通勤没有足够的连续空档，不能跨线上课程、准备或已预留休息拼接';
    issue(missing ? 'route-missing' : 'route-insufficient', `${before.location} ${before.end} → ${after.location} ${after.start}：${message}；已有预约保持不动，尚未解决。`, related, { from: before.location, to: after.location });
  }
  return { issues, connections, preparation };
}

export function summarizeScheduleFailures(days) {
  const failed = days.filter(day => day.feasible === false && !day.excluded);
  if (!failed.length) return '';
  const labels = { 'route-missing': '通勤路线缺失', 'route-insufficient': '连续通勤时间不足', 'online-preparation': '线上课前准备时间不足', 'class-gap': '课间休息不足', overlap: '预约重叠', lunch: '午休冲突', 'other-rest': '其他休息冲突', locked: '锁定安排冲突', infeasible: '固定安排冲突' };
  const counts = new Map();
  for (const day of failed) for (const code of new Set((day.issues?.length ? day.issues : [{ code: 'infeasible' }]).map(issue => issue.code))) counts.set(code, (counts.get(code) || 0) + 1);
  return `已生成预览，${failed.length} 个日期需要处理：${[...counts].map(([code, count]) => `${labels[code] || '排程冲突'} ${count} 天`).join('；')}。请查看日期详情；本次保留当天安排不会解决问题。没有自动更改任何安排。`;
}

// Booking acceptance must be able to move a flexible lunch within its window,
// rather than greedily picking a trip that consumes the only possible lunch.
export function planBookingConnections(input) {
  const baseline = analyzeScheduleConnections(input);
  const relevant = issues => input.relevantId ? issues.filter(issue => issue.relatedBookingIds.includes(input.relevantId)) : issues;
  if (relevant(baseline.issues).length || input.config.lunch.mode !== 'flexible') return baseline;
  const lunch = input.config.lunch;
  const reserved = (input.rests || []).some(rest => (rest.source === 'lunch' || rest.purpose === 'lunch') && minuteOf(rest.start) >= minuteOf(lunch.start) && minuteOf(rest.end) <= minuteOf(lunch.end) && minuteOf(rest.end) - minuteOf(rest.start) >= Number(lunch.duration));
  if (reserved) return baseline;
  const occupied = [...input.lessons, ...(input.rests || []), ...baseline.preparation.map(window => ({ ...window, from: window.preparationFrom }))].map(timed);
  for (let at = minuteOf(lunch.start); at + Number(lunch.duration) <= minuteOf(lunch.end); at++) {
    const until = at + Number(lunch.duration);
    if (occupied.some(item => overlap(at, until, item.from, item.until))) continue;
    const rest = { kind: 'rest', source: 'lunch', start: timeOf(at), end: timeOf(until) };
    const candidate = analyzeScheduleConnections({ ...input, rests: [...(input.rests || []), rest] });
    if (!relevant(candidate.issues).length) return { ...candidate, lunch: rest };
  }
  return { ...baseline, issues: [...baseline.issues, { code: 'lunch', message: '接受此课程后，无法在指定窗口内保留完整午餐时间。', relatedBookingIds: input.lessons.map(item => item.id).filter(Boolean) }] };
}
