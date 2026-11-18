import { isCalendarDate, addCalendarDays } from "./calendar-date.mjs";
import { minuteOf } from "./calendar-primitives.mjs";

export class ZonedWallTimeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ZonedWallTimeError";
    this.code = code;
  }
}
function invalid(code, message) {
  throw new ZonedWallTimeError(code, message);
}

// Wall labels are interpreted in the configured product zone, never process TZ.
export function createZonedWallTime(timeZone) {
  if (typeof timeZone !== "string" || !timeZone.trim()) invalid("timezone", "产品时区配置无效。");
  let format;
  try {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  } catch {
    invalid("timezone", "产品时区配置无效。");
  }
  const wall = (instant2) => {
    const parts = Object.fromEntries(format.formatToParts(instant2).map((part) => [part.type, part.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, second: Number(parts.second) };
  };
  function instant(date, time) {
    if (!isCalendarDate(date) || !Number.isFinite(minuteOf(time))) invalid("invalid-range", "日期或时间无效。");
    if (time === "24:00") return instant(addCalendarDays(date, 1), "00:00");
    const target = Date.parse(`${date}T${time}:00Z`);
    // Candidate zone offsets from the surrounding transition cover DST changes.
    const offsets = new Set([-36, 0, 36].map((hours) => {
      const at = target + hours * 36e5, w = wall(new Date(at));
      return Date.parse(`${w.date}T${w.time}:00Z`) - Math.floor(at / 6e4) * 6e4;
    }));
    const matches = [...offsets].map((offset) => new Date(target - offset)).filter((at) => {
      const w = wall(at);
      return w.date === date && w.time === time;
    });
    if (matches.length !== 1) invalid("ambiguous-time", "该本地时间不存在或有夏令时歧义，请选择明确时段。");
    return matches[0];
  }
  return { timeZone, wall, instant, currentMinute: (now) => {
    const w = wall(now);
    return minuteOf(w.time) + (w.second ? 1 : 0);
  } };
}
