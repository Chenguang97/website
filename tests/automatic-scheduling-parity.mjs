import assert from 'node:assert/strict';
import * as generator from '../js/domain/automatic-scheduling.mjs';
import * as configRules from '../js/domain/scheduling-config.mjs';
import * as feasibility from '../js/domain/booking-feasibility.mjs';
import * as calendar from '../js/domain/calendar-primitives.mjs';
import * as travel from '../js/domain/scheduling-travel.mjs';
const current = { ...generator, ...configRules, ...feasibility, ...calendar, ...travel };
import * as currentTimetable from '../js/domain/availability-timetable.mjs';
import * as currentBookings from '../js/domain/bookings.mjs';
import * as currentReview from '../js/domain/schedule-review.mjs';

import { readExpected, withOnlinePreparationDefault } from './fixtures/expected-values.mjs';
const expected = withOnlinePreparationDefault(readExpected(new URL('./fixtures/automatic-scheduling-expected.json', import.meta.url)));
let outputIndex = 0;
const freeze = (value) => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
let comparisons = 0;
  const compare = (name, input, next = current) => {
    const before = structuredClone(input);
    freeze(input);
    assert.deepEqual(next[name](...input), expected[outputIndex++], name);
    assert.deepEqual(input, before, `${name}: input remains unchanged`);
    comparisons++;
  };
  const date = '2026-11-16', coachId = 'maya';
  const range = (id, start, end, location = 'A', extra = {}) => ({ id, coachId, date, start, end, location, booked: false, custom: { retained: true }, ...extra });
  const fixed = range('booking', '09:30', '10:00', 'B', { booked: true, status: 'Booked', lessonPrice: 123, student: { name: 'Ada' } });
  for (const mode of ['none', 'fixed', 'flexible']) for (const start of ['09:00', '09:07', '22:00']) {
    const end = start === '22:00' ? '24:00' : '14:00';
    const config = current.createSchedulingConfig(['A', 'B', 'Zoom', 'Any served rink']);
    config.enabled = true;
    config.workDays[0] = { enabled: true, start, end };
    config.locations.forEach((place) => { place.windows = [{ days: [0], start, end }]; });
    config.travelRules = ['A', 'B'].flatMap((from) => ['A', 'B'].filter((to) => to !== from).map((to) => ({ from, to, days: [0], start: '00:00', end: '24:00', minutes: 17 })));
    config.lunch = { mode, start: start === '22:00' ? '23:00' : '12:07', end: start === '22:00' ? '23:40' : '13:10', duration: 23 };
    config.rests = [{ days: [0], start: start === '22:00' ? '22:45' : '11:01', end: start === '22:00' ? '22:50' : '11:09' }];
    for (const bookings of [[], [fixed], [fixed, { ...fixed, id: 'cancelled', status: 'Cancelled', start: '10:00', end: '10:30' }]]) {
      for (const locks of [[], [range('manual', '13:30', '14:00', 'A', { kind: 'open', locked: true, source: 'manual' })]]) {
        const input = { date, coachId, config: structuredClone(config), bookings, locks, durations: [23, 30], notBefore: start === '09:07' ? 557 : 0 };
        compare('generateDaySchedule', [input]);
        compare('checkScheduledBooking', [{ ...input, candidate: range('proposal', start, start === '22:00' ? '22:30' : '09:30', 'A'), availability: bookings }]);
        compare('reviewDaySchedule', [input], currentReview);
      }
    }
    compare('normalizeSchedulingConfig', [config, ['A', 'B']]);
    compare('validateSchedulingConfig', [config]);
    compare('schedulingConfigFingerprint', [config]);
    compare('getTravelRequirement', [config, 'A', 'B', date, 600]);
  }
  const config = current.normalizeSchedulingConfig({ workHoursSource: 'availability', enabled: true }, ['A', 'B']);
  const supply = [range('any', '09:07', '10:08', 'Any served rink'), range('zoom', '11:00', '11:30', 'Zoom'), range('midnight', '23:00', '24:00')];
  compare('schedulingConfigForAvailability', [config, supply, coachId, date], currentTimetable);
  compare('generateDaySchedule', [{ date, coachId, config: currentTimetable.schedulingConfigForAvailability(config, supply, coachId, date), bookings: supply }]);
  for (const planning of [
    { templates: [], dateOverrides: [range('special', '09:15', '09:45', 'B', { source: 'manual' })] },
    { templates: [{ coachId, effectiveFrom: date, workWeek: [{ weekday: 0, start: '09:00', end: '10:00', location: 'A' }] }], dateOverrides: [] },
  ]) {
    compare('weeklyAvailabilityTimetable', [supply, planning, coachId, date], currentTimetable);
    compare('underlyingAvailabilityTimetable', [supply, planning, [], coachId, date, date], currentTimetable);
  }
  compare('reserveBooking', [supply, { ...fixed, start: '09:15', end: '09:45' }], currentBookings);
  const reserved = currentBookings.reserveBooking(supply, { ...fixed, start: '09:15', end: '09:45' });
  let id = 0;
  const options = () => ({ now: new Date('2026-11-16T08:00:00Z'), calendarStep: 15, createId: () => `fixed-id-${++id}` });
  const before = structuredClone(reserved.slots);
  const result = currentBookings.cancelBookingInSchedule(freeze(reserved.slots), 'booking', { role: 'coach', name: 'Maya' }, options());
  id = 0;
  assert.deepEqual(result, expected[outputIndex++]);
  assert.deepEqual(reserved.slots, before);
  comparisons++;
  for (const time of ['00:00', '09:07', '24:00', '24:01', '9:00', 'invalid']) compare('minuteOf', [time]);
  for (const dates of [['2026-11-16', '2026-11-23'], ['2026-02-30', '2026-03-01']]) compare('datesInRange', dates);
  console.log(`Frozen scheduling expectations passed (${comparisons} exact comparisons; frozen inputs; fixed clock/IDs).`);
assert.equal(outputIndex, expected.length);
