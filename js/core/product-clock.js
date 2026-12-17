import { readServiceContext, readServiceBootstrap } from "./config.js";
import { createZonedWallTime } from "../domain/zoned-wall-time.mjs";

function notReady() {
  const error = new Error("服务时区或账号数据尚未就绪，请重新载入服务数据。");
  error.code = "service-timezone-unavailable";
  return error;
}
const identity = user => JSON.stringify([user?.id || null, user?.role || null, user?.coachId || null, user?.status || null]);

const pad = value => String(value).padStart(2, "0");
export function localCalendarDate(date) {
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Read the current port every time. No actor, projection or business clock cache.
// A captured operation deliberately keeps its own instant and wall-clock fields.
export function captureProductClock(now = new Date()) {
  const at = new Date(now.getTime());
  const context = readServiceContext();
  if (!context.service) {
    // Local mode reads one device wall clock: date and minutes share the same zone.
    return Object.freeze({ service: false, at, now: at, today: localCalendarDate(at), instant: undefined });
  }
  const bootstrap = readServiceBootstrap();
  const zone = bootstrap?.capabilities?.timeZone;
  if (context.mode !== "service" || context.reloadRequired || !bootstrap || bootstrap.service !== true
      || identity(context.user) !== identity(bootstrap.user) || typeof zone !== "string" || !zone.trim()) throw notReady();
  let time;
  try {
    time = createZonedWallTime(zone);
  } catch {
    throw notReady();
  }
  const wall = time.wall(at);
  const milliseconds = at.getTime();
  const clock = Object.freeze({
    getTime: () => milliseconds,
    getHours: () => Number(wall.time.slice(0, 2)),
    getMinutes: () => Number(wall.time.slice(3)),
    getSeconds: () => wall.second,
  });
  return Object.freeze({ service: true, timeZone: time.timeZone, at, today: wall.date, now: clock, instant: time.instant });
}
