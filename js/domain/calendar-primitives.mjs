export { dayOf, datesInRange } from "./calendar-date.mjs";

const minuteOf = (time) => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(time));
  if (!match) return NaN;
  const hours = Number(match[1]), minutes = Number(match[2]);
  return hours <= 24 && minutes < 60 && (hours < 24 || minutes === 0) ? hours * 60 + minutes : NaN;
};
const timeOf = (minute) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const overlap = (a, b, c, d) => a < d && b > c;
const validRange = (start, end) => Number.isFinite(minuteOf(start)) && minuteOf(end) > minuteOf(start);
// Legacy availability records use an unchecked fixed-width parser.
const recordMinuteOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export { minuteOf, timeOf, overlap, validRange, recordMinuteOf };

// Legacy persisted planning operations accept colon-separated numeric fields.
export function looseMinuteOf(time) { const [hours, minutes] = time.split(":").map(Number); return hours * 60 + minutes; }
