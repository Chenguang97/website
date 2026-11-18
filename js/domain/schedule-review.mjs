import { retainOnlineBufferSource, isOnlineBufferFor, isOnlineBuffer, preparationPlanningWindow, analyzeScheduleConnections, physicalCommuteAnchors, onlinePreparationWindows, isPhysicalLocation } from "./schedule-connections.mjs";
import { generateDaySchedule } from "./automatic-scheduling.mjs";
import { checkScheduledBooking } from "./booking-feasibility.mjs";
import { getTravelRequirement } from "./scheduling-travel.mjs";
import { minuteOf, timeOf, dayOf } from "./calendar-primitives.mjs";
import { isScheduledBooking as active } from "./booking-status.mjs";

const overlaps = (a, b) => a.start < b.end && a.end > b.start;
// Disabling automatic lunch does not authorize replacing other existing rests.
export function retainsRestWithoutLunch(block, config) {
  return config.lunch.mode === "none" && block.kind === "rest" && block.source !== "lunch" && !isOnlineBuffer(block);
}
export function daySchedulingConfig(config, planning, coachId, date) {
  const policy = planning.dateOverrides.find((item) => item.coachId === coachId && item.date === date && item.kind === "lunch-policy");
  return policy ? { ...config, lunch: { ...policy.lunch } } : config;
}
export function reservationLocks(planning, coachId, date) {
  return [...planning.locks, ...planning.blocks.filter((block) => block.kind === "rest" || block.kind === "commute" && isPhysicalLocation(block.origin || block.from) && isPhysicalLocation(block.destination || block.to))]
    .filter((block) => block.coachId === coachId && block.date === date && (block.kind !== "commute" || isPhysicalLocation(block.origin || block.from) && isPhysicalLocation(block.destination || block.to)))
    .map((block) => ({ ...retainOnlineBufferSource(block), locked: true, origin: block.origin || block.from, destination: block.destination || block.to }));
}
export function connectionIssues({ date, coachId, bookings, config, rests = [], estimates = [], preparationWindow = null }) {
  const lessons = bookings.filter(item => active(item) && item.coachId === coachId && item.date === date);
  const requiredRests = (config.rests || []).filter(rest => rest.days.includes(dayOf(date)));
  return analyzeScheduleConnections({ date, lessons: [...lessons, ...physicalCommuteAnchors(rests)], config, rests: [...rests, ...requiredRests], estimates, preparationWindow }).issues;
}
export function inspectScheduleDay({ date, coachId, bookings, config, planning, estimates = [] }) {
  const blocks = reservationLocks(planning, coachId, date);
  const activeBookings = bookings.filter((item) => active(item) && item.coachId === coachId && item.date === date);
  const issues = connectionIssues({ date, coachId, bookings, config, rests: blocks, estimates });
  for (const rest of blocks) if (activeBookings.some((booking) => overlaps(rest, booking))) issues.push({ code: rest.kind === "commute" ? "commute-overlap" : "rest-overlap", message: `${rest.start}–${rest.end} 已预留通勤或休息与预约重叠，需要重新优化。` });
  const ordered = activeBookings.filter(item => isPhysicalLocation(item.location)).slice().sort((a, b) => a.start.localeCompare(b.start));
  const required = [];
  for (let index = 1; index < ordered.length; index++) {
    const a = ordered[index - 1], b = ordered[index];
    if (a.location === b.location) continue;
    required.push([a, b]);
    if (!blocks.some((block) => block.kind === "commute" && block.origin === a.location && block.destination === b.location && block.start >= a.end && block.end <= b.start)) issues.push({ code: "missing-commute", message: `${a.location} → ${b.location} 需要预留通勤，请预览当天优化方案。` });
  }
  for (const block of blocks.filter((item) => item.kind === "commute" && item.source !== "manual")) {
    const supply = bookings.filter((slot) => isPhysicalLocation(slot.location) && slot.coachId === coachId && slot.date === date && (!slot.booked || active(slot)));
    const before = supply.filter((slot) => slot.end <= block.start).sort((a, b) => b.end.localeCompare(a.end))[0];
    const after = supply.filter((slot) => slot.start >= block.end).sort((a, b) => a.start.localeCompare(b.start))[0];
    if (!(before?.location === block.origin && after?.location === block.destination)) issues.push({ code: "review-commute", message: `${block.start}–${block.end} 的通勤可重新检查，已有安排暂不变更。` });
  }
  if (config.enabled && config.lunch.mode !== "none" && !blocks.some((block) => block.kind === "rest" && (block.source === "lunch" || block.purpose === "lunch") && block.start >= config.lunch.start && block.end <= config.lunch.end && minuteOf(block.end) - minuteOf(block.start) >= Number(config.lunch.duration))) issues.push({ code: "missing-lunch", message: "当天尚未预留符合设置的连续午休，请重新优化。" });
  return [...new Map(issues.map((issue) => [issue.message, issue])).values()];
}

// Every offered alternative has been run through the same travel/rest solver.
// Failed requests remain unresolved until the coach chooses a concrete alternative.
export function reviewDaySchedule(input) {
  const { date, coachId, config, bookings = [], locks = [] } = input;
  const preparationWindow = preparationPlanningWindow(config, date, input.notBefore || 0, input.currentMinute ?? input.notBefore ?? 0);
  const issues = connectionIssues({ date, coachId, bookings, config, rests: locks, estimates: input.estimates, preparationWindow });
  const run = (lunch) => ({ ...generateDaySchedule({ ...input, config: { ...config, lunch } }), coachId });
  let requested = run(config.lunch);
  if (config.lunch.mode === "fixed" && minuteOf(config.lunch.start) < (input.notBefore || 0) && !locks.some((lock) => lock.kind === "rest" && (lock.purpose === "lunch" || lock.source === "lunch"))) requested = { ...requested, feasible: false, reasons: ["指定午休已经开始或结束，不能通过本次优化修改过去的安排。"] };
  const workDay = config.workDays[dayOf(date)];
  if (requested.feasible !== false && workDay.enabled && config.lunch.mode !== "none" && !requested.blocks.some((block) => block.source === "lunch" || block.purpose === "lunch")) requested = { ...requested, feasible: false, reasons: ["指定范围内没有足够的连续时间安排午休。"] };
  if (issues.length) return { ...requested, feasible: false, issues, reasons: issues.map((issue) => issue.message), alternatives: [] };
  if (requested.feasible !== false) return { ...requested, lunchPolicy: config.lunch, issues: [], alternatives: [] };
  const failureIssues = requested.issues?.length ? requested.issues : [{ code: requested.reasons?.some(reason => reason.includes('休息')) ? 'other-rest' : 'infeasible', message: requested.reasons?.join(' ') || '固定安排无法同时满足。' }];
  if (config.lunch.mode === "none") return { ...requested, issues: failureIssues, alternatives: [] };
  const baseline = run({ mode: "none" });
  if (baseline.feasible === false) return { ...requested, issues: baseline.issues?.length ? baseline.issues : failureIssues, alternatives: [] };
  const alternatives = [], duration = config.lunch.mode === "fixed" ? minuteOf(config.lunch.end) - minuteOf(config.lunch.start) : Number(config.lunch.duration);
  const add = (id, label, lunch, day) => alternatives.push({ id, label, lunch, day: { ...day, lunchPolicy: lunch, issues: [], alternatives: [] } });
  if (config.lunch.mode === "flexible") for (let shorter = duration - 5; shorter >= 5; shorter -= 5) {
    const lunch = { ...config.lunch, duration: shorter }, day = run(lunch);
    if (day.feasible !== false) { add("shorter", `在原范围内缩短为 ${shorter} 分钟`, lunch, day); break; }
  }
  const work = config.workDays[dayOf(date)];
  const candidates = [];
  for (let at = Math.max(minuteOf(work.start), input.notBefore || 0); at + duration <= minuteOf(work.end); at += 15) {
    if (at >= minuteOf(config.lunch.start) && at + duration <= minuteOf(config.lunch.end)) continue;
    candidates.push(at);
  }
  candidates.sort((a, b) => Math.abs(a - minuteOf(config.lunch.start)) - Math.abs(b - minuteOf(config.lunch.start)) || a - b);
  for (const at of candidates) {
    const lunch = { mode: "fixed", start: timeOf(at), end: timeOf(at + duration), duration }, day = run(lunch);
    if (day.feasible !== false) { add("later", `移到 ${lunch.start}–${lunch.end}，保留完整 ${duration} 分钟`, lunch, day); break; }
  }
  add("self", "当天自主安排（保留必要通勤）", { mode: "none" }, baseline);
  return { ...requested, issues: [{ code: "lunch", message: `${config.lunch.start}–${config.lunch.end} 内无法容纳连续 ${duration} 分钟午休及必要通勤；未改变午休设置。` }], alternatives };
}

export function validatePreviewDay(day, input) {
  const errors = [];
  const config = { ...input.config, lunch: day.lunchPolicy || input.config.lunch };
  const work = config.workDays[dayOf(day.date)];
  for (const block of day.blocks.filter((item) => !item.locked)) {
    if (!Number.isFinite(minuteOf(block.start)) || minuteOf(block.end) <= minuteOf(block.start) || minuteOf(block.start) < Math.max(minuteOf(work.start), input.notBefore || 0) || minuteOf(block.end) > minuteOf(work.end)) errors.push("休息必须完整位于当天尚未开始的工作时间内。");
    if ([...(input.bookings || []).filter(active), ...day.blocks.filter((item) => item !== block)].some((item) => item.coachId === day.coachId && item.date === day.date && overlaps(block, item))) errors.push("通勤和休息不能与预约或其他占用重叠。");
    if (block.kind === "commute") {
      const travel = getTravelRequirement(config, block.from || block.origin, block.to || block.destination, day.date, minuteOf(block.start), input.estimates);
      if (!travel.known || minuteOf(block.end) - minuteOf(block.start) < travel.minutes) errors.push("通勤时段不足以完成该路线。");
    }
  }
  const blocks = [...(input.locks || []), ...day.blocks.filter((block) => block.source !== "class-gap")].map((block) => ({ ...retainOnlineBufferSource(block), locked: true, origin: block.origin || block.from, destination: block.destination || block.to }));
  const open = day.open.map((range, index) => ({ ...range, id: (input.locks || []).find(lock => lock.kind === "open" && lock.coachId === range.coachId && lock.date === range.date && lock.location === range.location && lock.start === range.start && lock.end === range.end)?.id || `preview-${index}`, booked: true, status: "Booked" }));
  for (const item of open) {
    if (minuteOf(item.start) < (input.notBefore || 0)) errors.push("不能修改已开始的开放时段。");
    const result = checkScheduledBooking({ candidate: { ...item, replacesBookingId: item.id }, bookings: [...(input.bookings || []), ...open], locks: blocks, config, estimates: input.estimates, currentMinute: input.currentMinute ?? input.notBefore ?? 0, notBefore: input.notBefore || 0 });
    if (!result.allowed) errors.push(`${item.start}–${item.end}：${result.message}`);
  }
  const preparationWindow = preparationPlanningWindow(config, day.date, input.notBefore || 0, input.currentMinute ?? input.notBefore ?? 0);
  const lessons = [...(input.bookings || []).filter(active), ...open];
  errors.push(...connectionIssues({ date: day.date, coachId: day.coachId, bookings: lessons, config, rests: blocks, estimates: input.estimates, preparationWindow }).map(issue => issue.message));
  for (const window of onlinePreparationWindows(lessons, config, preparationWindow).filter(window => window.preparationFrom < window.until && window.until >= (input.notBefore || 0))) {
    if (![...day.blocks, ...(input.locks || [])].some(block => isOnlineBufferFor(block, { id: window.bookingId, coachId: day.coachId, date: day.date }) && minuteOf(block.start) <= window.preparationFrom && minuteOf(block.end) >= window.until)) errors.push('线上课前准备时间不足：预览必须保留紧邻 Zoom 开始前的准备时段。');
  }
  return [...new Set(errors)];
}
