import { validOnlinePreparation } from "./scheduling-config.mjs";
import { isOnlineBuffer, preparationPlanningWindow, planBookingConnections, physicalCommuteAnchors, isPhysicalLocation } from "./schedule-connections.mjs";
import { minuteOf, timeOf, dayOf, overlap, validRange } from "./calendar-primitives.mjs";
import { isScheduledBooking as activeBooking } from "./booking-status.mjs";
function isLocationAvailable(config, location, date, start, end) {
  if (location === "Zoom") return true;
  let preparationConfig = config;
  if (config.workHoursSource === "availability") {
    return location === "Zoom" || Boolean(config.locations?.some((item) => item.name === location));
  }
  return Boolean(config.locations?.find((item) => item.name === location && item.included)?.windows?.some((window2) => window2.days?.includes(dayOf(date)) && minuteOf(window2.start) <= start && minuteOf(window2.end) >= end));
}
function getEffectiveLessonStarts({ start, end, durations, config, location, date, occupied = [], step = 15 }) {
  const result = [];
  for (let minute = Math.ceil(start / step) * step; minute < end; minute += step) {
    const fitting = [...new Set(durations.map(Number))].filter((duration) => duration > 0 && minute + duration <= end && (!config || isLocationAvailable(config, location, date, minute, minute + duration)) && !occupied.some((item) => overlap(minute, minute + duration, minuteOf(item.start), minuteOf(item.end))));
    if (fitting.length) result.push({ minute, durations: fitting });
  }
  return result;
}
const minutesOf = (item) => ({ ...item, from: minuteOf(item.start), until: minuteOf(item.end) });
function checkScheduledBooking({ candidate, bookings, locks = [], config, estimates = [], requireOpen = false, availability = [], currentMinute = 0, notBefore = currentMinute }) {
  const start = minuteOf(candidate.start), end = minuteOf(candidate.end), date = candidate.date;
  const fail = (reason, message, details = {}) => ({ allowed: false, reason, message, ...details });
  if (!validOnlinePreparation(config?.onlinePreparationMinutes)) return fail("config", "线上课前准备时间应为不小于 0 的整数分钟。");
  if (!validRange(candidate.start, candidate.end) || !candidate.location || candidate.location === "Any served rink") return fail("invalid", "请选择有效的课程时间与实际授课地点。");
  const others = bookings.filter((item) => activeBooking(item) && item.coachId === candidate.coachId && item.date === date && item.id !== candidate.replacesBookingId).map(minutesOf);
  const fixed = locks.filter(item => item.kind !== "commute" || isPhysicalLocation(item.origin || item.from) && isPhysicalLocation(item.destination || item.to)).filter((item) => item.coachId === candidate.coachId && item.date === date && (item.locked !== false || isOnlineBuffer(item) && minuteOf(item.start) <= currentMinute)).map(minutesOf);
  const conflict = others.find((item) => overlap(start, end, item.from, item.until));
  if (conflict) return fail("overlap", "课程时间与已有预约重叠，不能接受。", { conflictId: conflict.id });
  const occupancyFailure = item => {
    if (isOnlineBuffer(item)) {
      const prep = Number(config?.onlinePreparationMinutes ?? 0);
      return prep > 0 && end > item.until - prep
        ? fail('online-preparation', '线上课前准备时间不足：课程不能占用已预留的线上准备时段。')
        : fail('class-gap', '课间休息时间不足：课程不能占用已预留的课间休息。');
    }
    if (item.kind === 'commute') return fail('route-insufficient', '课程与已预留通勤重叠，连续通勤时间不足。');
    if (item.kind === 'rest' || item.source === 'rest-rule' || item.source === 'lunch') return fail(item.source === 'lunch' || item.purpose === 'lunch' ? 'lunch' : 'other-rest', '课程与必须休息时间重叠。');
    return fail('locked', '课程与锁定安排或必须休息时间重叠。');
  };
  const fixedConflict = fixed.find(item => overlap(start, end, item.from, item.until) && (item.kind !== 'open' || item.location !== candidate.location));
  if (fixedConflict) return occupancyFailure(fixedConflict);
  if (!config?.enabled) return { allowed: true, impacts: [] };
  const work = config.workDays[dayOf(date)];
  let preparationConfig = config;
  if (config.workHoursSource === "availability") {
    let coveredUntil = start;
    const currentWork = (availability.length ? availability : bookings).filter((item) => item.coachId === candidate.coachId && item.date === date && (!item.booked || activeBooking(item))).map(minutesOf).sort((a, b) => a.from - b.from);
    for (const range of currentWork) if (range.from <= coveredUntil && range.until > coveredUntil) coveredUntil = range.until;
    const from = Math.min(...currentWork.map(item => item.from)), until = Math.max(...currentWork.map(item => item.until));
    preparationConfig = { ...config, workDays: config.workDays.map((day, index) => index === dayOf(date) ? { ...day, start: timeOf(from), end: timeOf(until) } : day) };
    if (coveredUntil < end) return fail("work-hours", "课程不在当前开放安排内，请先调整对应日期的开放时段。");
  }
  if (config.workHoursSource !== "availability" && (!work?.enabled || start < minuteOf(work.start) || end > minuteOf(work.end))) return fail("work-hours", "课程不在已设置的工作时间内，请先调整对应日期的规则后重新检查。");
  if (!isLocationAvailable(config, candidate.location, date, start, end)) return fail("venue-window", "该地点在此时段的可授课条件尚未确认，请先补充地点可用时间。");
  const restRules = config.rests.filter((rest) => rest.days.includes(dayOf(date))).map(rest => minutesOf({ ...rest, source: "rest-rule" }));
  if (config.lunch.mode === "fixed") restRules.push(minutesOf({ start: config.lunch.start, end: config.lunch.end, source: "lunch" }));
  const blocking = [...fixed.filter((item) => item.kind !== "open" || item.location !== candidate.location), ...restRules];
  const restConflict = blocking.find(item => overlap(start, end, item.from, item.until));
  if (restConflict) return occupancyFailure(restConflict);
  // A concrete candidate is already range/venue validated above. Open coverage
  // below checks its exact interval; query-grid rounding must not reject it.
  if (requireOpen) {
    let coveredUntil = start;
    const open = availability.filter((item) => !item.booked && item.coachId === candidate.coachId && item.date === date && (item.location === candidate.location || item.location === "Any served rink")).map(minutesOf).sort((a2, b) => a2.from - b.from);
    for (const item of open) if (item.from <= coveredUntil && item.until > coveredUntil) coveredUntil = item.until;
    if (coveredUntil < end) return fail("not-open", "该地点在此时段未对外开放，不能直接插入预约。");
  }
  const lockedTravelAnchors = physicalCommuteAnchors(fixed);
  const anchors = [...others, ...lockedTravelAnchors, ...fixed.filter((item) => item.kind === "open" && item.location && !overlap(start, end, item.from, item.until))].sort((a2, b) => a2.from - b.from);
  const candidateId = candidate.id || "candidate";
  const onlineConnection = candidate.location === "Zoom" || anchors.some(item => item.location === "Zoom");
  const lessonAnchors = [...anchors.map(item => ({ ...item, start: timeOf(item.from), end: timeOf(item.until) })), { ...candidate, id: candidateId }];
  const preparationWindow = { ...preparationPlanningWindow(preparationConfig, date, notBefore, currentMinute), requiredBookingId: candidateId };
  const analysis = planBookingConnections({ date, lessons: lessonAnchors, relevantId: candidateId, config, rests: blocking, estimates, preparationWindow });
  const relatedIssue = analysis.issues.find(issue => issue.relatedBookingIds.includes(candidate.id) || !candidate.id && issue.relatedBookingIds.includes('candidate'));
  if (relatedIssue) {
    if (!onlineConnection && ["route-missing", "route-insufficient", "class-gap"].includes(relatedIssue.code)) {
      const anchor = anchors.find(item => relatedIssue.relatedBookingIds.includes(item.id));
      const before = anchor.until <= start;
      const from = before ? anchor.location : candidate.location, to = before ? candidate.location : anchor.location;
      const reason = relatedIssue.code === 'route-missing' ? 'travel-unknown' : relatedIssue.code === 'class-gap' ? 'gap' : 'travel-insufficient';
      return fail(reason, reason === 'travel-unknown' ? `尚未配置 ${from} → ${to} 在相应出发时段的通勤估算。` : `${from} → ${to} 与前后固定安排之间的时间不足，请调整方案或通勤估算后重新检查。`, { anchorId: anchor.id, from, to });
    }
    return fail(relatedIssue.code, relatedIssue.message, { issue: relatedIssue });
  }
  const impacts = analysis.connections.filter(item => item.relatedBookingIds.includes(candidateId)).map(item => ({ kind: "commute", date, start: item.start, end: item.end, from: item.from, to: item.to, relatedBookingIds: onlineConnection ? item.relatedBookingIds : [...item.relatedBookingIds.filter(id => id !== candidateId), ...[candidate.id].filter(Boolean)], source: "generated" }));
  return { allowed: true, impacts };
}

export { isLocationAvailable, getEffectiveLessonStarts, checkScheduledBooking, minutesOf };
