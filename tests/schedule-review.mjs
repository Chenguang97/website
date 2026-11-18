import assert from "node:assert/strict";
import { createSchedulingConfig } from "../js/domain/scheduling-config.mjs";
import { minuteOf } from "../js/domain/calendar-primitives.mjs";
import { reviewDaySchedule, connectionIssues, inspectScheduleDay, validatePreviewDay } from "../js/domain/schedule-review.mjs";
import { travelPresetsFor } from "../js/core/rink-catalog.js";

const date = "2035-01-01", coachId = "maya";
const config = createSchedulingConfig(["A", "B"]);
config.enabled = true; config.travelRules = travelPresetsFor(["A", "B"]);
config.workDays = Array.from({ length: 7 }, () => ({ enabled: true, start: "09:00", end: "17:00" }));
config.locations.forEach((place) => place.windows = [{ days: [0,1,2,3,4,5,6], start: "09:00", end: "17:00" }]);
const booking = (id, start, end, location) => ({ id, coachId, date, start, end, location, booked: true, status: "Booked" });
const bookings = [booking("a", "11:30", "12:00", "A"), booking("b", "12:30", "14:00", "B")];
const input = { date, coachId, config: { ...config, lunch: { mode: "flexible", start: "12:00", end: "14:00", duration: 30 } }, bookings, durations: [30] };
const untouched = JSON.stringify(input);
const failed = reviewDaySchedule(input);
assert.equal(failed.feasible, false);
assert(failed.issues.some((issue) => issue.code === "lunch"));
assert(failed.alternatives.some((option) => option.id === "self"));
assert(!failed.alternatives.some((option) => option.id === "shorter"), "A fully occupied lunch window cannot offer any shortened lunch.");
for (const option of failed.alternatives) {
  assert.notEqual(option.day.feasible, false);
  const blocks = option.day.blocks;
  for (const rest of blocks.filter((block) => block.kind === "rest")) {
    assert(![...bookings, ...blocks.filter((block) => block !== rest)].some((other) => minuteOf(other.start) < minuteOf(rest.end) && minuteOf(other.end) > minuteOf(rest.start)), "Rest is separate from appointments and commute.");
    assert(rest.start >= "09:00" && rest.end <= "17:00");
  }
  assert(blocks.some((block) => block.kind === "commute" && block.start === "12:00" && block.end === "12:30"));
}
const noLunch = failed.alternatives.find((option) => option.id === "self");
assert(noLunch.day.blocks.every((block) => block.source !== "lunch"));
const moved = failed.alternatives.find((option) => option.id === "later");
assert(moved && moved.lunch.duration === 30);
assert.equal(JSON.stringify(input), untouched);

const shorterInput = { ...input, bookings: [bookings[0], booking("b", "12:50", "14:00", "B")] };
const shortened = reviewDaySchedule(shorterInput);
assert.equal(shortened.feasible, false);
const twenty = shortened.alternatives.find((option) => option.id === "shorter");
assert.equal(twenty.lunch.duration, 20, "Thirty travel minutes leave only twenty actual rest minutes.");
assert.equal(shorterInput.config.lunch.duration, 30, "A feasible shorter option never changes the requested lunch without coach selection.");

const impossible = [bookings[0], booking("b", "12:20", "13:00", "B")];
const issues = connectionIssues({ date, coachId, config, bookings: impossible });
assert(issues.some((issue) => issue.message.includes("通勤少 10 分钟") && issue.message.includes("尚未解决")));
assert.equal(reviewDaySchedule({ ...input, bookings: impossible }).feasible, false);
assert.equal(reviewDaySchedule({ ...input, bookings: impossible }).alternatives.length, 0, "Self-managed lunch cannot solve impossible travel.");
const planning = { locks: [], blocks: [] };
assert(inspectScheduleDay({ date, coachId, bookings: impossible, config, planning }).some((issue) => issue.message.includes("通勤少 10 分钟")));
assert.deepEqual(inspectScheduleDay({ date, coachId, bookings: [bookings[0]], config, planning }), [], "A still reasonable single-venue day needs no reoptimization suggestion.");

const future = reviewDaySchedule({ ...input, config: { ...config, lunch: { mode: "none" } }, notBefore: 900 });
assert(future.open.every((range) => minuteOf(range.start) >= 900));
const manual = structuredClone(noLunch.day);
manual.coachId = coachId;
manual.blocks.find((block) => block.kind === "commute").end = "12:40";
assert(validatePreviewDay(manual, { ...input, config: { ...config, lunch: { mode: "none" } } }).length > 0, "An edited plan cannot overlap a fixed appointment.");
console.log("Schedule review passed (travel before lunch, verified alternatives, immutable requests, exact deficits, future-only changes).");

const { weeklyAvailabilityTimetable } = await import("../js/domain/availability-timetable.mjs");
const recurring = ["2035-01-01", "2035-01-08", "2035-01-15"].map((date) => ({ id: date, coachId, date, start: "09:00", end: "12:00", location: "A", booked: false }));
const foundation = { templates: [], dateOverrides: [] };
const weekBefore = weeklyAvailabilityTimetable(recurring, foundation, coachId, date);
const optimized = recurring.map((slot) => slot.date === date ? { ...slot, start: "10:00" } : slot);
const withBasis = { templates: [], dateOverrides: [{ coachId, date, kind: "optimization-basis", source: "optimization", ranges: [{ start: "09:00", end: "12:00", location: "A" }] }] };
assert.deepEqual(weeklyAvailabilityTimetable(optimized, withBasis, coachId, date), weekBefore, "A date-specific optimized result can never become a new weekly foundation.");
