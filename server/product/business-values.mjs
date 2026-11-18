import { createZonedWallTime, ZonedWallTimeError } from "../../js/domain/zoned-wall-time.mjs";
import { createHash } from "node:crypto";
import { isCalendarDate, addCalendarDays } from "../../js/domain/calendar-date.mjs";
import { validRange, minuteOf } from "../../js/domain/calendar-primitives.mjs";
class BusinessError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}
const fail = (code, message, status = 422, details) => {
  throw new BusinessError(status, code, message, details);
};
const copy = (value) => JSON.parse(JSON.stringify(value));
function object(value, label = "payload") {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("invalid", `${label} 必须是对象。`);
  return value;
}
function keys(value, allowed) {
  object(value);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail("invalid-field", `不支持字段 ${key}。`);
}
function text(value, label, max = 500, optional = false) {
  if (optional && value === void 0) return "";
  if (typeof value !== "string" || !value.trim() || value.length > max) fail("invalid", `${label} 无效。`);
  return value.trim();
}
function range(value) {
  object(value, "时段");
  if (!isCalendarDate(value.date) || !validRange(value.start, value.end)) fail("invalid-range", "日期或时段无效；不支持跨日课程。");
  return value;
}
function boundedDates(start, end, limit) {
  if (!isCalendarDate(start) || !isCalendarDate(end) || start > end || (Date.parse(end + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 864e5 >= limit) fail("invalid-range", `日期范围须为1到${limit}天。`);
  return Array.from({ length: Math.round((Date.parse(end + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 864e5) + 1 }, (_, index) => addCalendarDays(start, index));
}
const overlaps = (a, b) => a.date === b.date && minuteOf(a.start) < minuteOf(b.end) && minuteOf(a.end) > minuteOf(b.start);
const active = (row) => row.booked && String(row.status || "").toLowerCase() !== "cancelled";
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}
const signature = (value) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
function workspace(value) {
  const data = copy(value);
  data.schemaVersion ??= 1;
  data.coachProfiles ??= {};
  for (const key of ["slots", "blockedExceptions", "bookingRequests", "rinks", "freestyleSessions", "waitlist", "bookingUndo", "rinkPermissions"]) data[key] ??= [];
  data.scheduling ??= {};
  for (const key of ["configs", "generatedConfigFingerprints"]) data.scheduling[key] ??= {};
  for (const key of ["locks", "blocks", "templates", "dateOverrides", "suggestions"]) data.scheduling[key] ??= [];
  return data;
}
// HTTP/domain error mapping stays server-owned; the wall-time algorithm is shared.
function productTime(timeZone) {
  function mapped(operation) {
    try {
      return operation();
    } catch (error) {
      if (error instanceof ZonedWallTimeError) fail(error.code, error.message, error.code === "timezone" ? 500 : 422);
      throw error;
    }
  }
  // Preserve Intl's original argument handling at this existing server API.
  // The service factory still supplies its configured zone; browser metadata
  // never uses this compatibility wrapper or an implicit machine-zone default.
  let zone;
  try {
    zone = new Intl.DateTimeFormat("en-CA", { timeZone }).resolvedOptions().timeZone;
  } catch {
    fail("timezone", "产品时区配置无效。", 500);
  }
  const time = mapped(() => createZonedWallTime(zone));
  return { ...time, timeZone, instant: (date, value) => mapped(() => time.instant(date, value)) };
}
export {
  BusinessError,
  active,
  boundedDates,
  canonical,
  copy,
  fail,
  keys,
  object,
  overlaps,
  productTime,
  range,
  signature,
  text,
  workspace
};
