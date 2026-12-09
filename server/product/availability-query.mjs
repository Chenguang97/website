import { resolveWeeklySupply } from '../../js/domain/weekly-supply.mjs';
import { intersectFreestyleAvailability } from "../../js/domain/freestyle-sessions.mjs";
import { sessionOfferDetails } from "./session-details.mjs";
import { profileIsPublished } from "./profile-values.mjs";
import { minuteOf, timeOf } from "../../js/domain/calendar-primitives.mjs";
import { allowedRinkNames } from "./rink-permissions.mjs";
import { bookingAllowed, configFor } from "./schedule-authority.mjs";
import { boundedDates, fail, keys } from "./business-values.mjs";
// Explicit authoritative student query. Filter date/coach before evaluating the
// same kernel used by book; no client-supplied snapshot or fake demo estimate.
function queryAvailability({ data, actor, input, now, time }) {
  if (actor.role !== "student") fail("forbidden", "请使用学生身份查询可预约课程。", 403);
  keys(input, ["coachId", "date", "start", "end", "lessonId", "duration", "location"]);
  const start = input.date || input.start, end = input.date || input.end;
  const dates = boundedDates(start, end, 31);
  if (!dates.length || dates.length > 31) fail("invalid-range", "查询须为1到31个有效日期。");
  if (input.duration !== void 0 && (!Number.isInteger(Number(input.duration)) || Number(input.duration) <= 0)) fail("invalid", "课程分钟数无效。");
  let resolved = data.slots;
  for (const coachId of new Set(data.scheduling.templates.filter(row => !input.coachId || row.coachId === input.coachId).map(row => row.coachId))) {
    resolved = resolveWeeklySupply(resolved, data.scheduling, data.blockedExceptions, coachId, start, end);
  }
  data = { ...data, slots: resolved };
  const dateSet = new Set(dates), slots = [], configs = /* @__PURE__ */ new Map(), seen = /* @__PURE__ */ new Set();
  const days = /* @__PURE__ */ new Map();
  for (const row of data.slots) if (dateSet.has(row.date)) {
    if (!days.has(row.date)) days.set(row.date, []);
    days.get(row.date).push(row);
  }
  const dayData = new Map([...days].map(([date, rows]) => [date, { ...data, slots: rows, freestyleSessions: data.freestyleSessions.filter(row => row.date === date), blockedExceptions: data.blockedExceptions.filter((row) => row.date === date), scheduling: { ...data.scheduling, locks: data.scheduling.locks.filter((row) => row.date === date), blocks: data.scheduling.blocks.filter((row) => row.date === date) } }]));
  for (const source of data.slots.filter((row) => !row.booked && dateSet.has(row.date) && (!input.coachId || row.coachId === input.coachId))) {
    const profile = data.coachProfiles[source.coachId];
    if (!profileIsPublished(profile)) continue;
    const lessons = (profile.lessonOptions || []).filter((lesson) => (!input.lessonId || lesson.id === input.lessonId) && (!input.duration || Number(lesson.duration) === Number(input.duration)));
    const granted = allowedRinkNames(data, source.coachId);
    const locations = source.location === "Any served rink" ? (profile.servedRinks || []).filter((name) => granted.includes(name)) : [source.location];
    const candidates = locations.filter(name => !input.location || input.location === name).flatMap(location => {
      const windows = intersectFreestyleAvailability({ ...source, location }, dayData.get(source.date).freestyleSessions, data.rinks);
      const starts = new Set();
      for (const window of windows) {
        starts.add(minuteOf(window.start));
        for (let at = Math.ceil(minuteOf(window.start) / 15) * 15; at < minuteOf(window.end); at += 15) starts.add(at);
      }
      return [...starts].sort((a, b) => a - b).map(at => ({ at, location }));
    });
    candidates.sort((a, b) => a.at - b.at); // Stable location order at equal starts.
    if (!configs.has(source.coachId)) {
      try {
        configs.set(source.coachId, configFor(data, source.coachId));
      } catch (error) {
        if (error.status >= 400 && error.status < 500) configs.set(source.coachId, null);
        else throw error;
      }
    }
    if (!configs.get(source.coachId)) continue;
    for (const { at, location } of candidates) for (const lesson of lessons) {
      const candidate = { ...source, id: "availability-candidate", start: timeOf(at), end: timeOf(at + Number(lesson.duration)), location, studentUserId: actor.id };
      if (time.instant(source.date, candidate.start).getTime() - now.getTime() < 120 * 6e4) continue;
      let accepted;
      try {
        accepted = bookingAllowed(dayData.get(source.date), candidate, { requireOpen: true, config: configs.get(source.coachId), now, time });
      } catch (error) {
        if (error.status >= 400 && error.status < 500) continue;
        throw error;
      }
      const key = `${source.coachId}|${source.date}|${candidate.start}|${location}|${lesson.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      slots.push({ key, id: source.id, sourceSlotId: source.id, coachId: source.coachId, date: source.date, start: candidate.start, end: candidate.end, location, lessonId: lesson.id, lessonName: lesson.name, duration: Number(lesson.duration), price: Number(lesson.price), ...sessionOfferDetails(accepted.matchingSessions, location) });
    }
  }
  return slots.map(({ key, ...row }) => row);
}
export {
  queryAvailability
};
