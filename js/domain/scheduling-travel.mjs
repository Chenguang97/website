import { minuteOf, timeOf, dayOf, overlap } from "./calendar-primitives.mjs";
function getTravelRequirement(config, from, to, date, departureMinute, estimates = []) {
  if (from === "Zoom" || to === "Zoom") return { known: false, reason: "online-has-no-physical-route" };
  if (!from || !to) return { known: false, reason: "location-unknown" };
  if (from === to) return { known: true, minutes: 0, source: "same-location" };
  const applicable = (rule2) => rule2.from === from && rule2.to === to && (rule2.date ? rule2.date === date : rule2.days?.includes(dayOf(date))) && departureMinute >= minuteOf(rule2.start) && departureMinute < minuteOf(rule2.end);
  const rules = (config.travelRules || []).filter(applicable);
  rules.sort((a, b) => Number(a.source === "platform-preset") - Number(b.source === "platform-preset") || Number(Boolean(b.date)) - Number(Boolean(a.date)) || minuteOf(a.end) - minuteOf(a.start) - (minuteOf(b.end) - minuteOf(b.start)));
  const rule = rules[0];
  if (rule && Number.isFinite(Number(rule.minutes)) && Number(rule.minutes) > 0) return { known: true, minutes: Number(rule.minutes), source: rule.source || "coach", ruleId: rule.id };
  const estimate = estimates.find(applicable);
  if (estimate && Number.isFinite(Number(estimate.drivingMinutes)) && Number(estimate.drivingMinutes) > 0) return { known: true, minutes: Math.ceil(Number(estimate.drivingMinutes)) + Number(config.travelBuffer || 0), source: "google", estimatedAt: estimate.estimatedAt };
  return { known: false, reason: "travel-unknown", from, to, date, departure: timeOf(departureMinute) };
}
function canConnect({ from, to, date, start, end, config, rests, estimates, sameGap = false }) {
  if (from === to) return { allowed: end - start >= (sameGap ? Number(config.sameRinkGap) : 0), minutes: sameGap ? Number(config.sameRinkGap) : 0 };
  let missing, known = false;
  for (let departure = start; departure <= end; departure += 1) {
    const travel = getTravelRequirement(config, from, to, date, departure, estimates);
    if (!travel.known) {
      missing ||= travel;
      continue;
    }
    known = true;
    if (departure + travel.minutes > end) continue;
    if (rests.some((rest) => overlap(departure, departure + travel.minutes, rest.from, rest.until))) continue;
    return { allowed: true, minutes: travel.minutes, departure, source: travel.source, ruleId: travel.ruleId };
  }
  return { allowed: false, reason: known ? "travel-insufficient" : "travel-unknown", missing };
}

export { getTravelRequirement, canConnect };
