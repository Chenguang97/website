import { validOnlinePreparation } from "./scheduling-config.mjs";
import { isOnlineBuffer, preparationPlanningWindow, analyzeScheduleConnections, onlinePreparationReservations, physicalCommuteAnchors, isPhysicalLocation } from "./schedule-connections.mjs";
import { minuteOf, timeOf, dayOf, overlap } from "./calendar-primitives.mjs";
import { isScheduledBooking as activeBooking } from "./booking-status.mjs";
import { minutesOf } from "./booking-feasibility.mjs";
import { getTravelRequirement, canConnect } from "./scheduling-travel.mjs";
function buildDayConstraints({ date, coachId, config, bookings = [], locks = [], durations = [30], estimates = [], notBefore = 0, currentMinute = notBefore }) {
  if (!validOnlinePreparation(config.onlinePreparationMinutes)) return { date, coachId, feasible: false, open: [], blocks: [], issues: [{ code: "config", message: "线上课前准备时间应为不小于 0 的整数分钟。" }], reasons: ["线上课前准备时间应为不小于 0 的整数分钟。"] };
  const fail = (code, message) => ({ date, feasible: false, open: [], blocks: [], reasons: [message], issues: [{ code, message }] });
  const originalWork = config.workDays[dayOf(date)];
  const work = { ...originalWork, start: timeOf(Math.max(minuteOf(originalWork.start), notBefore)) };
  if (!work?.enabled) return { date, open: locks.filter((item) => item.coachId === coachId && item.date === date && item.kind === "open" && item.locked !== false).map((item) => ({ ...item, locked: true, source: "manual" })), blocks: [], reasons: [], unchangedBookings: bookings.filter((item) => activeBooking(item) && item.coachId === coachId && item.date === date) };
  if (notBefore >= minuteOf(work.end)) return { date, coachId, open: [], blocks: [], reasons: ["当天可优化的工作时间已结束。"], unchangedBookings: bookings.filter((slot) => activeBooking(slot) && slot.coachId === coachId && slot.date === date).map((slot) => slot.id) };
  const places = config.locations.filter((item) => item.included && item.windows?.length).map((item) => item.name);
  const lesson = Math.min(...durations.map(Number).filter((value) => value > 0));
  if (!Number.isFinite(lesson)) return fail("config", "没有可用于排程的有效课程时长。");
  const fixedBookings = bookings.filter((item) => activeBooking(item) && item.coachId === coachId && item.date === date).map((item) => ({ ...minutesOf(item), kind: "booking" })).sort((a2, b) => a2.from - b.from);
  const dayLocks = locks.filter(item => item.kind !== "commute" || isPhysicalLocation(item.origin || item.from) && isPhysicalLocation(item.destination || item.to)).filter((item) => item.coachId === coachId && item.date === date && (item.locked !== false || isOnlineBuffer(item) && minuteOf(item.start) <= currentMinute)).map(minutesOf);
  const lockedCommutes = dayLocks.filter((item) => item.kind === "commute" && isPhysicalLocation(item.origin) && isPhysicalLocation(item.destination)).map((item) => ({ ...item, entryLocation: item.origin, location: item.destination }));
  for (const commute of lockedCommutes) {
    const estimate = getTravelRequirement(config, commute.origin, commute.destination, date, commute.from, estimates);
    if (!estimate.known || commute.until - commute.from < estimate.minutes) return fail("route-insufficient", "锁定安排与通勤估算不一致，已保留锁定部分；请调整估算或锁定时间。");
  }
  const openLocks = dayLocks.filter((item) => item.kind === "open").flatMap((lock) => {
    let parts = [lock];
    for (const booking of fixedBookings) if (booking.location === lock.location) parts = parts.flatMap((part) => {
      if (!overlap(part.from, part.until, booking.from, booking.until)) return [part];
      return [part.from < booking.from ? { ...part, until: booking.from } : null, part.until > booking.until ? { ...part, from: booking.until } : null].filter(Boolean);
    });
    return parts;
  });
  const anchors = [...fixedBookings, ...lockedCommutes, ...openLocks].sort((a2, b) => a2.from - b.from);
  const lockedLunch = dayLocks.find((item) => item.kind === "rest" && item.purpose === "lunch");
  const rests = [...config.rests.filter((item) => item.days.includes(dayOf(date)) && !dayLocks.some((lock) => lock.kind === "rest" && lock.start === item.start && lock.end === item.end)).map((item) => ({ ...minutesOf(item), kind: "rest", source: "rest-rule" })), ...dayLocks.filter((item) => item.kind === "rest")];
  if (config.lunch.mode === "fixed" && !lockedLunch) rests.push({ kind: "rest", source: "lunch", from: minuteOf(config.lunch.start), until: minuteOf(config.lunch.end), title: "午餐" });
  const occupiedRests = rests.filter(rest => rest.source !== "manual" && fixedBookings.some(booking => overlap(rest.from, rest.until, booking.from, booking.until)));
  if (occupiedRests.length) {
    const message = "必须休息与已有预约无法同时满足，未更改该日期；请调整休息条件，原预约继续保留。";
    return { ...fail("other-rest", message), issues: [...new Set(occupiedRests.map(rest => rest.source === "lunch" || rest.purpose === "lunch" ? "lunch" : "other-rest"))].map(code => ({ code, message })) };
  }
  if (anchors.some((anchor) => anchor.kind !== "booking" && rests.some((rest) => overlap(anchor.from, anchor.until, rest.from, rest.until)))) return fail("locked", "锁定安排与必须休息时间冲突，已保留原状；请调整规则或锁定部分。");
  const preparationWindow = preparationPlanningWindow(config, date, notBefore, currentMinute);
  const connections = analyzeScheduleConnections({ date, lessons: [...fixedBookings, ...openLocks, ...physicalCommuteAnchors(lockedCommutes)], config, rests: [...rests, ...lockedCommutes], estimates, preparationWindow });
  if (anchors.some(item => item.location === 'Zoom') && connections.issues.length) return { date, coachId, feasible: false, open: [], blocks: [], issues: connections.issues, reasons: connections.issues.map(issue => issue.message), unchangedBookings: fixedBookings.map(item => item.id) };
  rests.push(...onlinePreparationReservations([...fixedBookings, ...openLocks], config, rests, preparationWindow).map(item => ({ ...item, from: Math.max(0, item.from) })));
  const reasons = new Set();
  if (!places.length && !anchors.some(item => item.location === "Zoom")) return fail("availability", "当前日历没有可用于排程的冰场开放时段。");
  if ([...anchors, ...rests].some((item) => !Number.isFinite(item.from) || item.until <= item.from)) return fail("invalid", "固定安排包含无效时间，已保留原状。");
  if (dayLocks.some((lock) => fixedBookings.some((booking) => overlap(lock.from, lock.until, booking.from, booking.until) && (lock.kind !== "open" || lock.location !== booking.location)))) return fail("locked", "锁定安排与已有预约冲突，已保留固定安排；请调整锁定条件。");
  const legacyGaps = [];
  for (let i = 1; i < fixedBookings.length; i += 1) {
    const a2 = fixedBookings[i - 1], b = fixedBookings[i];
    if (a2.location !== "Zoom" && b.location !== "Zoom" && a2.until <= b.from && !canConnect({ from: a2.location, to: b.location, date, start: a2.until, end: b.from, config, rests, estimates, sameGap: true }).allowed) legacyGaps.push({ from: a2.until, until: b.from, target: b.id });
  }
  if (legacyGaps.length) reasons.add("部分旧预约之间的空档不足以新增完整课程及通勤，未在这些空档新增开放时间。");
  const start = Math.min(minuteOf(work.start), ...anchors.map((item) => item.from));
  const end = Math.max(minuteOf(work.end), ...anchors.map((item) => item.until));
  if (lockedLunch && config.lunch.mode !== "none" && (lockedLunch.from < minuteOf(config.lunch.start) || lockedLunch.until > minuteOf(config.lunch.end) || lockedLunch.until - lockedLunch.from < (config.lunch.mode === "fixed" ? minuteOf(config.lunch.end) - minuteOf(config.lunch.start) : Number(config.lunch.duration)) || config.lunch.mode === "fixed" && lockedLunch.from !== minuteOf(config.lunch.start))) return fail("lunch", "锁定安排中的午餐不满足当前午餐规则，已保留原状；请调整规则或锁定时间。");
  const lunchRequired = config.lunch.mode === "flexible" && !lockedLunch;
  return { constraints: { date, coachId, config, estimates, notBefore, work, places, lesson, fixedBookings, anchors, rests, openLocks, legacyGaps, start, end, lunchRequired, reasons, currentMinute } };
}

export { buildDayConstraints };
