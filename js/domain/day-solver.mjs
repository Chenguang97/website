import { isOnlineBuffer, isPhysicalLocation } from "./schedule-connections.mjs";
import { minuteOf, overlap } from "./calendar-primitives.mjs";
import { getTravelRequirement } from "./scheduling-travel.mjs";
import { isLocationAvailable } from "./booking-feasibility.mjs";
// Stable Map insertion, strict score replacement and action order define tie-breaking.
export function solveDayConstraints(context) {
  const { date, config, estimates, notBefore, work, places, lesson, anchors, rests, legacyGaps, start, end, lunchRequired } = context;
  const layers = Array.from({ length: end + 1 }, () => new Map());
  const keyOf = (node2) => `${node2.location || ""}|${node2.lunch ? 1 : 0}|${node2.cooldown}${node2.onlineCooldown && node2.cooldown ? "|online" : ""}`;
  const put = (node2) => {
    if (node2.time > end) return;
    const key = keyOf(node2), old = layers[node2.time].get(key);
    if (!old || node2.score > old.score) layers[node2.time].set(key, node2);
  };
  put({ time: start, location: null, lunch: !lunchRequired, cooldown: 0, score: 0, previous: null, action: null });
  const blocked = (a2, b) => [...anchors, ...rests, ...legacyGaps].some((item) => overlap(a2, b, item.from, item.until));
  const lunchBlocked = (from, until) => [...anchors, ...legacyGaps, ...rests.map(rest => isOnlineBuffer(rest) ? { ...rest, from: Math.max(rest.from, rest.preparationFrom ?? rest.from) } : rest)].some(item => overlap(from, until, item.from, item.until));
  const missingTravel = new Set();
  const travelPlaces = [...new Set([...places, ...anchors.flatMap((anchor) => [anchor.location, anchor.entryLocation].filter(isPhysicalLocation))])];
  for (let time = start; time < end; time += 1) {
    for (const node2 of layers[time].values()) {
      const advance = (duration, patch, action, score = 0) => put({ ...node2, time: time + duration, cooldown: Math.max(0, node2.cooldown - duration), ...patch, score: node2.score + score, previous: node2, action });
      const anchor = anchors.find((item) => item.from === time);
      if (anchor) {
        const grandfathered = legacyGaps.some((gap) => gap.target === anchor.id);
        if (anchor.location === "Zoom" ? node2.cooldown > 0 : node2.location && node2.location !== (anchor.entryLocation || anchor.location) && !grandfathered) continue;
        if (node2.cooldown > 0 && (node2.onlineCooldown || node2.location === anchor.location) && !grandfathered) continue;
        advance(anchor.until - time, { onlineCooldown: anchor.location === "Zoom", location: anchor.location === "Zoom" ? node2.location : anchor.location, cooldown: Number(config.sameRinkGap) }, { kind: "anchor", id: anchor.id });
        continue;
      }
      if (anchors.some((item) => time > item.from && time < item.until)) continue;
      advance(1, {}, node2.cooldown > 0 && time >= notBefore && !blocked(time, time + 1) ? { kind: "rest", source: "class-gap", from: time, until: time + 1, title: "课间休息" } : null);
      if (rests.some((item) => time >= item.from && time < item.until) || legacyGaps.some((item) => time >= item.from && time < item.until)) continue;
      if (!node2.lunch && time >= notBefore && time >= minuteOf(config.lunch.start) && time + Number(config.lunch.duration) <= minuteOf(config.lunch.end) && !lunchBlocked(time, time + Number(config.lunch.duration))) advance(Number(config.lunch.duration), { lunch: true }, { kind: "rest", source: "lunch", from: time, until: time + Number(config.lunch.duration), location: node2.location, title: "午餐" });
      for (const place of travelPlaces) {
        if (node2.location && node2.location !== place) {
          const travel = getTravelRequirement(config, node2.location, place, date, time, estimates);
          if (!travel.known) {
            missingTravel.add(`${node2.location} → ${place}`);
            continue;
          }
          if (!blocked(time, time + travel.minutes)) advance(travel.minutes, { location: place, cooldown: node2.onlineCooldown ? Math.max(0, node2.cooldown - travel.minutes) : 0 }, { kind: "commute", from: time, until: time + travel.minutes, origin: node2.location, destination: place, source: "generated" }, -travel.minutes - lesson / 2);
          continue;
        }
        if (node2.cooldown || time % config.startStep !== 0 || time < minuteOf(work.start) || time + lesson > minuteOf(work.end) || blocked(time, time + lesson) || !isLocationAvailable(config, place, date, time, time + lesson)) continue;
        advance(lesson, { location: place, cooldown: Number(config.sameRinkGap), onlineCooldown: false }, { kind: "open", from: time, until: time + lesson, location: place }, lesson);
      }
    }
  }
  const candidates = [...layers[end].values()].filter((node2) => node2.lunch);
  const best = candidates.sort((a2, b) => b.score - a2.score)[0];
  return { best, missingTravel };
}
