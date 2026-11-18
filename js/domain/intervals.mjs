import { overlap } from "./calendar-primitives.mjs";

// Arithmetic only. Callers own parsing, coach/date/location selection, record
// identity and metadata. Preserve cut order and legacy non-overlap behavior.
export function subtractMinuteInterval(from, until, cuts) {
  let ranges = [[from, until]];
  for (const [start, end] of cuts) ranges = ranges.flatMap(([left, right]) => {
    if (!overlap(left, right, start, end)) return [[left, right]];
    return [[left, Math.min(right, start)], [Math.max(left, end), right]].filter(([a, b]) => b > a);
  });
  return ranges;
}
