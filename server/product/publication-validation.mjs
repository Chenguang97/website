import { getTravelRequirement } from "../../js/domain/scheduling-travel.mjs";
import { isOnlineBuffer, planBookingConnections, preparationPlanningWindow, physicalCommuteAnchors, onlinePreparationWindows, inspectExistingPreparation } from "../../js/domain/schedule-connections.mjs";
import { minuteOf, dayOf, validRange } from "../../js/domain/calendar-primitives.mjs";
import { active, overlaps } from "./business-values.mjs";

function occupancyIssue(block) {
  if (isOnlineBuffer(block)) return { code: "online-preparation", message: "开放供给不能占用已预留的线上课前准备时间。" };
  if (block.kind === "commute") return { code: "route-insufficient", message: "开放供给不能占用已预留的连续通勤时间。" };
  if (block.source === "lunch" || block.purpose === "lunch") return { code: "lunch", message: "开放供给不能占用必须午休。" };
  return { code: "other-rest", message: "开放供给不能占用锁定安排或必须休息。" };
}

// The shared connection kernel's physical endpoints carry location, not a
// class duration. A locked supply range commits the place at both boundaries;
// it does not become a real lesson or incur a gap at every fragment boundary.
function lockedSupplyAnchors(locks) {
  return physicalCommuteAnchors(locks.filter(row => row.kind === "open").map(row => ({
    ...row, kind: "commute", origin: row.location, destination: row.location,
  })));
}

// Publication commits supply and reserved occupancies, not a simultaneous class
// for every wire fragment. Actual appointments use the shared solver unchanged;
// future lesson selection uses bookingAllowed against these published facts.
export function validatePublicationSupply(open, input) {
  const { date, coachId, config, locks = [], bookings = [], notBefore = 0 } = input;
  const issues = [];
  const work = config.workDays[dayOf(date)];
  const appointments = bookings.filter(row => active(row) && row.coachId === coachId && row.date === date);
  const policyRests = (config.rests || []).filter(rest => rest.days.includes(dayOf(date))).map(rest => ({ ...rest, date, coachId, kind: "rest", source: "rest-rule" }));
  if (config.lunch.mode === "fixed") policyRests.push({ date, coachId, kind: "rest", source: "lunch", start: config.lunch.start, end: config.lunch.end });
  const additionalRests = policyRests.filter(rest => !locks.some(lock => lock.kind === "rest" && lock.start === rest.start && lock.end === rest.end));
  const occupied = [...locks.filter(row => row.kind !== "open"), ...additionalRests];
  // Reuse the actual-course connection/lunch/preparation kernel. A generator
  // additionally tries to allocate hypothetical lessons; publication must not.
  const preparationWindow = preparationPlanningWindow(config, date, notBefore, input.currentMinute ?? notBefore);
  const connections = planBookingConnections({ date, config,
    lessons: [...appointments, ...physicalCommuteAnchors(locks), ...lockedSupplyAnchors(locks)],
    rests: [...locks, ...additionalRests], estimates: input.estimates,
    preparationWindow,
  });
  // Historical anchors still locate the coach for a future connection, but a
  // new publication cannot retroactively enforce a gap between past lessons.
  const futureIds = new Set([...appointments, ...locks].filter(row => minuteOf(row.start) >= notBefore).map(row => row.id));
  const historicalIds = new Set([...appointments, ...locks].filter(row => minuteOf(row.start) < notBefore).map(row => row.id));
  issues.push(...connections.issues.filter(issue => !issue.relatedBookingIds?.length
    || issue.relatedBookingIds.some(id => futureIds.has(id) || !historicalIds.has(id))));
  // A published real Zoom appointment needs its actual dedicated reservation,
  // not merely a solver's ability to create one later. Reuse the shared evidence
  // inspector, including originalSource, association and conflict checks.
  for (const window of onlinePreparationWindows(appointments, config, preparationWindow).filter(window => window.preparationFrom < window.until && window.until >= notBefore)) {
    const lesson = appointments.find(row => row.id === window.bookingId);
    const evidence = inspectExistingPreparation({ lesson, config, rests: locks, lessons: appointments, window: preparationWindow });
    if (!evidence.block) issues.push({ code: "online-preparation", message: "线上课前准备时间不足：真实 Zoom 预约须保留完整、专属且关联的准备占用。", bookingId: lesson.id });
  }
  for (const lock of locks.filter(row => row.kind === "open" && minuteOf(row.end) > notBefore)) {
    if (appointments.some(row => row.location !== lock.location && overlaps(row, lock))) issues.push({ code: "locked", message: "锁定开放地点不能与另一地点的真实预约重叠。", blockId: lock.id });
    if (occupied.some(block => overlaps(block, lock))) issues.push({ code: "locked", message: "锁定开放供给不能占用通勤、准备或必须休息。", blockId: lock.id });
  }
  for (const block of occupied) {
    if (minuteOf(block.end) <= notBefore) continue;
    if (appointments.some(row => overlaps(row, block))) issues.push({ ...occupancyIssue(block), message: "已预留通勤、准备或休息不能与真实预约重叠。", blockId: block.id });
    if (!validRange(block.start, block.end)) issues.push({ code: "invalid", message: "排程占用时间无效。", blockId: block.id });
    if (block.kind === "commute") {
      const travel = getTravelRequirement(config, block.origin || block.from, block.destination || block.to, date, minuteOf(block.start), input.estimates);
      if (!travel.known || minuteOf(block.end) - minuteOf(block.start) < travel.minutes) issues.push({ code: travel.known ? "route-insufficient" : "route-missing", message: "已预留通勤须具有真实路线及完整连续时长。", blockId: block.id });
    }
    if (block.kind === "commute" && occupied.some(other => other !== block && (other.id === undefined || other.id !== block.id) && other.kind !== "commute" && overlaps(other, block))) issues.push({ code: "route-insufficient", message: "连续通勤不能占用已预留的准备或休息时间。", blockId: block.id });
  }
  for (const row of open) {
    if (!validRange(row.start, row.end) || minuteOf(row.start) < notBefore) issues.push({ code: "work-hours", message: "不能修改已开始或无效的开放供给。", slotId: row.id });
    if (config.workHoursSource !== "availability" && (!work?.enabled || minuteOf(row.start) < minuteOf(work.start) || minuteOf(row.end) > minuteOf(work.end))) issues.push({ code: "work-hours", message: "开放供给不在已设置的工作时间内。", slotId: row.id });
    if (appointments.some(booking => overlaps(row, booking))) issues.push({ code: "overlap", message: "开放供给不能与真实预约重叠。", slotId: row.id });
    for (const block of occupied.filter(block => overlaps(row, block))) issues.push({ ...occupancyIssue(block), slotId: row.id, blockId: block.id });
    for (const lock of locks.filter(lock => lock.kind === "open" && lock.location !== row.location && overlaps(row, lock))) issues.push({ code: "locked", message: "开放供给与另一个地点的锁定安排重叠。", slotId: row.id, blockId: lock.id });
  }
  return issues;
}
