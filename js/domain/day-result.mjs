import { isOnlineBuffer, separatePreparationFromRests } from "./schedule-connections.mjs";
import { timeOf } from "./calendar-primitives.mjs";
export function createDayResult(context, { best, missingTravel }) {
  const { date, coachId, rests, fixedBookings, openLocks, currentMinute, reasons: originalReasons } = context;
  const reasons = new Set(originalReasons);
  if (!best) return { date, feasible: false, open: [], blocks: [], reasons: ["固定安排或必须休息条件下无可行方案，已保留现有预约和锁定安排。"], issues: [{ code: "infeasible", message: "固定安排或必须休息条件下无可行方案，已保留现有预约和锁定安排。" }] };
  const actions = [];
  for (let node2 = best; node2; node2 = node2.previous) if (node2.action && node2.action.kind !== "anchor") actions.push(node2.action);
  actions.reverse();
  const merged = [];
  for (const action of actions) {
    const previous = merged.at(-1);
    if (previous?.kind === action.kind && ["open", "rest"].includes(action.kind) && previous.location === action.location && previous.source === action.source && previous.until === action.from) previous.until = action.until;
    else merged.push({ ...action });
  }
  const open = merged.filter((item) => item.kind === "open").map((item) => ({ date, coachId, start: timeOf(item.from), end: timeOf(item.until), location: item.location, source: "generated" }));
  const blocks = [...merged.filter((item) => item.kind !== "open"), ...rests.flatMap(rest => isOnlineBuffer(rest) && rest.id === undefined && !rest.locked ? separatePreparationFromRests([rest], merged) : [rest])].map((item, index) => {
    if (isOnlineBuffer(item) && (item.locked || item.id !== undefined && item.from <= currentMinute)) {
      const { from, until, ...original } = item;
      return { ...original, date, coachId, start: timeOf(from), end: timeOf(until), locked: true };
    }
    return { id: `plan-${coachId}-${date}-${item.kind}-${index}`, date, coachId, kind: item.kind, start: timeOf(item.from), end: timeOf(item.until), from: item.origin, to: item.destination, title: item.title, source: item.source || "manual", relatedBookingIds: item.bookingId !== undefined ? [item.bookingId] : fixedBookings.filter((booking) => booking.until === item.from || booking.from === item.until).map((booking) => booking.id) };
  });
  for (const pair of missingTravel) reasons.add(`${pair} 缺少适用通勤估算，未生成依赖该路径的新开放安排。`);
  for (const lock of openLocks) open.push({ date, coachId, start: timeOf(lock.from), end: timeOf(lock.until), location: lock.location, source: "manual", locked: true });
  return { date, open, blocks, reasons: [...reasons], unchangedBookings: fixedBookings.map((item) => item.id) };
}
