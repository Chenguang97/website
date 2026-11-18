import { minuteOf, timeOf } from './calendar-primitives.mjs';
import { subtractMinuteInterval } from './intervals.mjs';
export const availabilityRangesOverlap = (a, b) => a.date === b.date && minuteOf(a.start) < minuteOf(b.end) && minuteOf(a.end) > minuteOf(b.start);
export function subtractAvailability(range, blockers) {
  let parts = [range];
  for (const block of blockers) parts = parts.flatMap(part => {
    if (!availabilityRangesOverlap(part, block)) return [part];
    const from = minuteOf(part.start), until = minuteOf(part.end);
    return subtractMinuteInterval(from, until, [[minuteOf(block.start), minuteOf(block.end)]])
      .map(([start, end]) => ({ ...part, start: start === from ? part.start : timeOf(start), end: end === until ? part.end : timeOf(end) }));
  });
  return parts;
}
