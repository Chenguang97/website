import assert from "node:assert/strict";
import { createSchedulingConfig, validateSchedulingConfig, normalizeSchedulingConfig, schedulingConfigFingerprint } from "../js/domain/scheduling-config.mjs";
import { getTravelRequirement } from "../js/domain/scheduling-travel.mjs";
import { checkScheduledBooking, getEffectiveLessonStarts } from "../js/domain/booking-feasibility.mjs";
import { generateDaySchedule } from "../js/domain/automatic-scheduling.mjs";
import { datesInRange } from "../js/domain/calendar-primitives.mjs";

const date = "2026-11-16";
const config = createSchedulingConfig(["A", "B", "C"]);
config.enabled = true;
for (const location of config.locations) location.windows = [{ days: [0, 1, 2, 3, 4], start: "06:00", end: "17:30" }];
for (const from of ["A", "B", "C"]) for (const to of ["A", "B", "C"]) if (from !== to) config.travelRules.push({ id: `${from}-${to}`, from, to, days: [0, 1, 2, 3, 4], start: "00:00", end: "24:00", minutes: 30 });
const booking = (id, start, end, location) => ({ id, coachId: "maya", date, start, end, location, booked: true });
const candidate = { id: "new", coachId: "maya", date, start: "10:00", end: "10:30", location: "B" };
assert.deepEqual(validateSchedulingConfig(config), []);
assert.equal(createSchedulingConfig(["A"]).workDays[0].end, "17:30");
assert.equal(createSchedulingConfig(["A"]).sameRinkGap, 0);
assert.equal(validateSchedulingConfig(createSchedulingConfig(["A"])).some((message) => message.includes("全天")), true);
assert.equal(getTravelRequirement({ ...config, travelRules: [] }, "A", "B", date, 600).known, false);
assert.equal(getTravelRequirement(config, "A", "B", date, 600).minutes, 30);
assert.equal(getTravelRequirement({ ...config, travelRules: [] }, "A", "B", date, 600, [{ from: "A", to: "B", date, start: "10:00", end: "10:30", drivingMinutes: 28 }]).minutes, 38);
assert.equal(checkScheduledBooking({ candidate, bookings: [booking("prev", "09:00", "09:40", "A")], config }).allowed, false);
assert.equal(checkScheduledBooking({ candidate, bookings: [booking("prev", "09:00", "09:30", "A"), booking("next", "11:00", "11:30", "A")], config }).allowed, true);
assert.equal(checkScheduledBooking({ candidate, bookings: [booking("prev", "09:00", "09:30", "A"), booking("next", "10:45", "11:30", "A")], config }).allowed, false);
assert.equal(checkScheduledBooking({ candidate, bookings: [booking("overlap", "09:45", "10:15", "B")], config }).reason, "overlap");
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: "09:30", end: "10:00", location: "A" }, bookings: [booking("prev", "09:00", "09:30", "A")], config }).allowed, true);
assert.equal(checkScheduledBooking({ candidate, bookings: [], config, requireOpen: true, availability: [{ coachId: "maya", date, start: "09:00", end: "12:00", location: "A" }] }).reason, "not-open");
assert.deepEqual(getEffectiveLessonStarts({ start: 540, end: 560, durations: [15, 30] }), [{ minute: 540, durations: [15] }]);
assert.deepEqual(getEffectiveLessonStarts({ start: 540, end: 585, durations: [30, 45, 60] })[0].durations, [30, 45]);
const fixed = [booking("B", "10:00", "10:30", "B"), booking("C", "12:00", "12:30", "C")];
const input = JSON.stringify(fixed);
const generated = generateDaySchedule({ date, coachId: "maya", config, bookings: fixed, durations: [30, 45, 60] });
assert(generated.open.length > 0);
assert.equal(JSON.stringify(fixed), input);
for (const open of generated.open) assert.equal(checkScheduledBooking({ candidate: { ...open, id: "verify" }, bookings: fixed, config }).allowed, true, JSON.stringify(open));
assert.deepEqual(generated, generateDaySchedule({ date, coachId: "maya", config, bookings: fixed, durations: [30, 45, 60] }));
const locked = [{ id: "lock", coachId: "maya", date, start: "13:00", end: "14:00", location: "A", kind: "open", locked: true }];
const withLock = generateDaySchedule({ date, coachId: "maya", config, bookings: fixed, locks: locked, durations: [30] });
assert(withLock.open.some((item) => item.locked && item.start === "13:00" && item.location === "A"));
const grandfathered = generateDaySchedule({ date, coachId: "maya", config, bookings: [booking("oldA", "08:00", "09:00", "A"), booking("oldB", "09:10", "09:40", "B")], durations: [30] });
assert(grandfathered.open.some((item) => item.start >= "09:40"));
assert(!grandfathered.open.some((item) => item.start >= "09:00" && item.start < "09:10"));
const missing = generateDaySchedule({ date, coachId: "maya", config: { ...config, travelRules: [] }, bookings: fixed, durations: [30] });
assert(missing.reasons.length > 0);
const lunch = generateDaySchedule({ date, coachId: "maya", config: { ...config, lunch: { mode: "flexible", start: "12:00", end: "14:00", duration: 30 } }, bookings: fixed, durations: [30] });
assert(lunch.blocks.some((block) => block.source === "lunch" && block.start >= "12:00" && block.end <= "14:00" && Number(block.end.slice(0, 2)) * 60 + Number(block.end.slice(3)) - Number(block.start.slice(0, 2)) * 60 - Number(block.start.slice(3)) === 30), "A two-hour flexible window must reserve exactly 30 continuous minutes.");
const tailConfig = structuredClone(config);
tailConfig.workDays[0] = { enabled: true, start: "09:00", end: "12:00" };
tailConfig.locations.find((location) => location.name === "B").windows = [{ days: [0], start: "11:00", end: "12:00" }];
tailConfig.locations.find((location) => location.name === "C").included = false;
const tail = generateDaySchedule({ date, coachId: "maya", config: tailConfig, bookings: [booking("tail-B", "11:00", "11:30", "B")], durations: [30] });
assert(tail.open.some((open) => open.start === "11:30" && open.end === "12:00" && open.location === "B"));
assert(!tail.blocks.some((block) => block.kind === "commute" && block.from === "B" && block.to === "A"), "A short unbooked A tail must not force a return trip.");
const direct = generateDaySchedule({ date, coachId: "maya", config, bookings: [booking("direct-B", "10:00", "10:30", "B"), booking("direct-C", "11:00", "11:30", "C")], durations: [30] });
assert(direct.blocks.some((block) => block.kind === "commute" && block.from === "B" && block.to === "C" && block.start === "10:30" && block.end === "11:00"));
const restConfig = { ...config, rests: [{ days: [0], start: "15:00", end: "15:30" }] };
const resting = generateDaySchedule({ date, coachId: "maya", config: restConfig, bookings: [], durations: [30] });
assert(resting.blocks.some((block) => block.kind === "rest" && block.source === "rest-rule"));
assert(!resting.open.some((open) => open.start < "15:30" && open.end > "15:00"));
assert.equal(getTravelRequirement({ ...config, travelRules: config.travelRules.filter((rule) => rule.from !== "B" || rule.to !== "A") }, "B", "A", date, 600).known, false);
const lockedMeal = [{ id: "meal-lock", coachId: "maya", date, kind: "rest", purpose: "lunch", start: "12:00", end: "12:30", locked: true }];
const singleMeal = generateDaySchedule({ date, coachId: "maya", config: { ...config, lunch: { mode: "flexible", start: "12:00", end: "14:00", duration: 30 } }, locks: lockedMeal, durations: [30] });
assert(!singleMeal.blocks.some((block) => block.source === "lunch"), "A locked lunch must satisfy the lunch rule instead of causing a second lunch.");
const lockedCommute = [{ id: "route-lock", coachId: "maya", date, kind: "commute", start: "09:30", end: "10:00", origin: "A", destination: "B", locked: true }];
const fixedTrip = generateDaySchedule({ date, coachId: "maya", config, locks: lockedCommute, bookings: [booking("trip-A", "09:00", "09:30", "A"), booking("trip-B", "10:00", "10:30", "B")], durations: [30] });
assert(fixedTrip.open.length > 0);
assert(!fixedTrip.open.some((open) => open.start < "10:00" && open.end > "09:30"));
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: "09:45", end: "10:00" }, config, bookings: [], locks: lockedCommute }).allowed, false);
const insideLock = generateDaySchedule({ date, coachId: "maya", config, locks: [{ ...locked[0], start: "09:00", end: "12:00" }], bookings: [booking("locked-lesson", "10:00", "10:30", "A")], durations: [30] });
assert.deepEqual(insideLock.reasons, []);
assert(insideLock.open.some((open) => open.locked && open.start === "09:00" && open.end === "10:00"));
assert(insideLock.open.some((open) => open.locked && open.start === "10:30" && open.end === "12:00"));
assert(!insideLock.open.some((open) => open.start < "10:30" && open.end > "10:00"));
assert.deepEqual(datesInRange("2026-99-01", "2026-99-02"), []);
assert.deepEqual(datesInRange("2026-02-30", "2026-03-01"), []);
assert(validateSchedulingConfig({ ...config, lunch: { mode: "flexible", start: "12:00", end: "13:00", duration: 0.5 } }).length > 0);
const impossibleRest = generateDaySchedule({ date, coachId: "maya", config: { ...config, lunch: { mode: "fixed", start: "10:00", end: "11:00", duration: 30 } }, bookings: [booking("meal-overlap", "10:00", "10:30", "A")] });
assert.equal(impossibleRest.feasible, false, "A required lunch must not be drawn over an immutable existing lesson.");
console.log("Automatic scheduling rule tests passed.");

// Work hours come from live open ranges, preserving gaps and date-specific venues.
const { availabilityTimetable, schedulingConfigForAvailability } = await import('../js/domain/availability-timetable.mjs');
const live = [
  { id: 'a', coachId: 'maya', date, start: '08:00', end: '08:30', location: 'A' },
  { id: 'b', coachId: 'maya', date, start: '08:30', end: '09:00', location: 'A' },
  { id: 'c', coachId: 'maya', date, start: '10:00', end: '11:00', location: 'B' },
  booking('fixed', '09:00', '09:30', 'A')
];
const liveBefore = JSON.stringify(live);
assert.deepEqual(availabilityTimetable(live, 'maya', date, date).map(({ start, end, location }) => ({ start, end, location })), [
  { start: '08:00', end: '09:00', location: 'A' }, { start: '10:00', end: '11:00', location: 'B' }
]);
const calendarConfig = { ...config, workHoursSource: 'availability', locations: config.locations.map((place) => ({ ...place, windows: [] })) };
const dayConfig = schedulingConfigForAvailability(calendarConfig, live, 'maya', date);
assert.deepEqual(dayConfig.locations[0].windows, [{ days: [0], start: '08:00', end: '09:00' }]);
assert.deepEqual(dayConfig.locations[1].windows, [{ days: [0], start: '10:00', end: '11:00' }]);
assert.equal(schedulingConfigForAvailability(calendarConfig, live, 'maya', '2026-11-17').workDays[1].enabled, false);
const plan = generateDaySchedule({ date, coachId: 'maya', config: dayConfig, bookings: live, durations: [30] });
assert(plan.open.every((open) => live.some((slot) => !slot.booked && slot.location === open.location && slot.start <= open.start && slot.end >= open.end) || (open.location === 'A' && open.start >= '08:00' && open.end <= '09:00')));
assert.equal(JSON.stringify(live), liveBefore);
assert.equal(calendarConfig.locations[0].windows.length, 0);
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: '15:00', end: '15:30', location: 'A' }, bookings: live, availability: live, config: calendarConfig }).reason, 'work-hours', 'Calendar work hours must also constrain new booking proposals.');

// Removed settings cannot narrow the live calendar, or expand it into all-day supply.
const legacyCalendarConfig = { ...calendarConfig, locations: config.locations.map((place) => ({ ...place, included: false, windows: [{ days: [], start: 'bad', end: '' }] })) };
const normalizedCalendar = normalizeSchedulingConfig(legacyCalendarConfig, ['A', 'B', 'C']);
assert.deepEqual(validateSchedulingConfig(normalizedCalendar), []);
assert(normalizedCalendar.locations.every((place) => place.included && place.windows.length === 0));
const legacyBefore = JSON.stringify(legacyCalendarConfig);
const fromLegacy = schedulingConfigForAvailability(legacyCalendarConfig, live, 'maya', date);
assert.deepEqual(fromLegacy.locations.map((place) => place.windows), dayConfig.locations.map((place) => place.windows));
assert.equal(JSON.stringify(legacyCalendarConfig), legacyBefore, 'Deriving calendar constraints must not mutate persisted legacy settings.');
const flexibleSupply = [...live, { coachId: 'maya', date, start: '13:00', end: '14:00', location: 'Any served rink' }, { coachId: 'other', date, start: '00:00', end: '24:00', location: 'A' }];
const flexibleDay = schedulingConfigForAvailability(normalizedCalendar, flexibleSupply, 'maya', date);
assert.deepEqual(flexibleDay.locations[2].windows, [{ days: [0], start: '13:00', end: '14:00' }], 'A profile rink without explicit supply is only a candidate during the unrestricted block.');
const flexiblePlan = generateDaySchedule({ date, coachId: 'maya', config: flexibleDay, bookings: flexibleSupply, durations: [30] });
assert(flexiblePlan.open.some((open) => open.start >= '13:00' && open.end <= '14:00'));
for (const open of flexiblePlan.open) {
  assert(['A', 'B', 'C'].includes(open.location));
  assert(flexibleDay.locations.find((place) => place.name === open.location).windows.some((window) => window.start <= open.start && window.end >= open.end), 'No generated interval may escape the current calendar time/place constraints.');
}
assert(generateDaySchedule({ date: '2026-11-17', coachId: 'maya', config: schedulingConfigForAvailability(normalizedCalendar, flexibleSupply, 'maya', '2026-11-17') }).open.length === 0, 'Profile rinks alone never imply an open day.');
const movedSupply = [{ coachId: 'maya', date, start: '15:00', end: '16:00', location: 'C' }];
const movedPlan = generateDaySchedule({ date, coachId: 'maya', config: schedulingConfigForAvailability(normalizedCalendar, movedSupply, 'maya', date), bookings: movedSupply, durations: [30] });
assert(movedPlan.open.length > 0 && movedPlan.open.every((open) => open.location === 'C' && open.start >= '15:00' && open.end <= '16:00'), 'Regeneration reads revised draft times and locations.');

const { weeklyAvailabilityTimetable, patchWeeklyAvailability, dateForWeekday } = await import('../js/domain/availability-timetable.mjs');
const recurring = ['2026-11-16', '2026-11-23', '2026-11-30'].flatMap((date) => [{ coachId: 'maya', date, start: '09:00', end: '11:00', location: 'A' }]);
const special = { coachId: 'maya', date: '2026-11-16', start: '14:00', end: '15:00', location: 'B' };
const planning = { templates: [], dateOverrides: [{ ...special, source: 'manual' }] };
assert.deepEqual(weeklyAvailabilityTimetable([...recurring, special], planning, 'maya', '2026-11-16'), [{ weekday: 0, start: '09:00', end: '11:00', location: 'A' }], 'A single-date override must never become a weekly rule.');
assert.deepEqual(weeklyAvailabilityTimetable([special], { templates: [], dateOverrides: [] }, 'maya', '2026-11-16'), [], 'One occurrence alone cannot establish repetition.');
const weekend = patchWeeklyAvailability([], 5, '09:00', '10:00', 'B');
assert.equal(weekend[0].weekday, 5);
assert.deepEqual(patchWeeklyAvailability(weekend, 5, '09:00', '10:00'), []);
assert.deepEqual(weeklyAvailabilityTimetable(recurring, { templates: [{ coachId: 'maya', effectiveFrom: '2026-11-16', workWeek: [] }], dateOverrides: [] }, 'maya', '2026-11-16'), [], 'Explicit closure must not revive legacy occurrences.');
assert.equal(dateForWeekday('2026-11-18', 0), '2026-11-23');

// Each lunch mode uses only its relevant settings; fixed end time is authoritative.
const fixedLunchConfig = { ...config, lunch: { mode: "fixed", start: "12:15", end: "13:45", duration: 5 } };
assert.deepEqual(validateSchedulingConfig({ ...fixedLunchConfig, lunch: { ...fixedLunchConfig.lunch, duration: 999 } }), [], 'Fixed time validation must ignore an obsolete independent duration.');
assert.equal(normalizeSchedulingConfig(fixedLunchConfig, ['A', 'B', 'C']).lunch.duration, 90);
const fixedLunchPlan = generateDaySchedule({ date, coachId: 'maya', config: fixedLunchConfig });
assert(fixedLunchPlan.blocks.some((block) => block.source === 'lunch' && block.start === '12:15' && block.end === '13:45'), 'A fixed lunch must cover its complete start/end range.');
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: '13:00', end: '13:30', location: 'A' }, bookings: [], config: fixedLunchConfig }).allowed, false, 'Booking validation must use the same fixed end, even with a stale duration.');
const selfLunchConfig = { ...config, lunch: { mode: 'none', start: 'invalid', end: '', duration: -1 } };
assert.deepEqual(validateSchedulingConfig(selfLunchConfig), [], 'Self-managed lunch ignores inactive time and duration fields.');
const selfLunchPlan = generateDaySchedule({ date, coachId: 'maya', config: selfLunchConfig });
assert(!selfLunchPlan.blocks.some((block) => block.source === 'lunch'), 'Self-managed lunch must not create automatic meal breaks.');
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: '12:30', end: '13:00', location: 'A' }, bookings: [], config: selfLunchConfig }).allowed, true);
assert(validateSchedulingConfig({ ...fixedLunchConfig, lunch: { mode: 'fixed', start: '13:00', end: '12:00' } }).some((message) => message.includes('结束时间')));
assert(validateSchedulingConfig({ ...config, lunch: { mode: 'flexible', start: '12:00', end: '12:20', duration: 30 } }).some((message) => message.includes('可安排范围')));

assert.equal(schedulingConfigFingerprint(selfLunchConfig), schedulingConfigFingerprint({ ...selfLunchConfig, lunch: { mode: 'none' } }), 'Hidden inactive fields must not invalidate an otherwise identical preview or block saving.');
assert.equal(schedulingConfigFingerprint(fixedLunchConfig), schedulingConfigFingerprint({ ...fixedLunchConfig, lunch: { ...fixedLunchConfig.lunch, duration: 90 } }), 'A derived fixed duration must not create a false rule change.');
assert.notEqual(schedulingConfigFingerprint({ ...config, lunch: { mode: 'flexible', start: '12:00', end: '14:00', duration: 30 } }), schedulingConfigFingerprint({ ...config, lunch: { mode: 'flexible', start: '12:00', end: '14:00', duration: 45 } }));

// Obsolete order constraints never reject a booking or bias a generated route.
const obsoleteOrder = { ...config, preferenceOrder: ['C', 'B', 'A'], mandatoryOrder: true };
assert.deepEqual(generateDaySchedule({ date, coachId: 'maya', config: obsoleteOrder, bookings: fixed, durations: [30] }), generateDaySchedule({ date, coachId: 'maya', config, bookings: fixed, durations: [30] }));
assert.deepEqual(checkScheduledBooking({ candidate, bookings: [booking('prior', '09:00', '09:30', 'A')], config: obsoleteOrder }), checkScheduledBooking({ candidate, bookings: [booking('prior', '09:00', '09:30', 'A')], config }));
assert.equal(schedulingConfigFingerprint(obsoleteOrder), schedulingConfigFingerprint(config));
assert.equal('preferenceOrder' in normalizeSchedulingConfig(obsoleteOrder, ['A', 'B', 'C']), false);
assert.equal('mandatoryOrder' in normalizeSchedulingConfig(obsoleteOrder, ['A', 'B', 'C']), false);
