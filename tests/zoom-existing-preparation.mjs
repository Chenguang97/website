import { reviewOptimizationInput } from "../js/domain/scheduling-context.mjs";
function previewDay(owner, coachId, date, config, now) { const [input] = owner.getCoachOptimizationInputs(coachId, [date], config, now); return { input, day: reviewOptimizationInput(input) }; }
import assert from 'node:assert/strict';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { generateDaySchedule } from '../js/domain/automatic-scheduling.mjs';
import { reviewDaySchedule, validatePreviewDay, reservationLocks } from '../js/domain/schedule-review.mjs';
import { checkScheduledBooking } from '../js/domain/booking-feasibility.mjs';
import { createOwnerApp, plain } from './fixtures/core-owner-harness.mjs';

const coachId = 'maya', date = '2035-01-08';
const config = createSchedulingConfig(['A']);
Object.assign(config, { enabled: true, onlinePreparationMinutes: 10 });
config.workDays = Array.from({ length: 7 }, () => ({ enabled: true, start: '08:00', end: '18:00' }));
config.locations[0].windows = [{ days: [0,1,2,3,4,5,6], start: '08:00', end: '18:00' }];
const booking = { id: 'z', coachId, date, start: '08:10', end: '09:00', location: 'Zoom', booked: true, status: 'Booked', lessonPrice: 123, unknown: { keep: [1] } };
const prep = { id: 'existing-prep', coachId, date, start: '08:00', end: '08:10', kind: 'rest', source: 'online-preparation', relatedBookingIds: ['z'], locked: true, unknown: { keep: [2] } };
const baseline = { date, coachId, config, notBefore: 485, currentMinute: 485, bookings: [booking], locks: [prep], durations: [30] };
const copy = value => JSON.parse(JSON.stringify(value));
const cases = [
  ['existing', {}, true],
  ['started without explicit lock', { locks: [{ ...prep, locked: false }] }, true],
  ['runtime manual projection', { locks: [{ ...prep, source: 'manual', originalSource: 'online-preparation' }] }, true],
  ['missing', { locks: [] }, false],
  ['split fragments', { locks: [{ ...prep, end: '08:05' }, { ...prep, id: 'remainder', start: '08:05' }] }, false],
  ['incomplete', { locks: [{ ...prep, start: '08:02' }] }, false],
  ['unrelated', { locks: [{ ...prep, relatedBookingIds: ['other'] }] }, false],
  ['ordinary rest', { locks: [{ ...prep, source: 'manual', title: '线上课前准备' }] }, false],
  ['class gap', { locks: [{ ...prep, source: 'online-class-gap' }] }, false],
  ['fake Zoom commute', { locks: [{ ...prep, kind: 'commute', source: 'generated', from: 'A', to: 'Zoom' }] }, false],
  ['increased to 15', { config: { ...config, onlinePreparationMinutes: 15 } }, false],
  ['overlapping booking', { bookings: [booking, { ...booking, id: 'other', location: 'A', start: '08:00', end: '08:02' }] }, false],
  ['overlapping commute', { locks: [prep, { id: 'trip', coachId, date, kind: 'commute', source: 'manual', locked: true, start: '08:00', end: '08:03', from: 'A', to: 'B', origin: 'A', destination: 'B' }] }, false],
  ['different coach', { locks: [{ ...prep, coachId: 'other' }] }, false],
  ['different day', { locks: [{ ...prep, date: '2035-01-09' }] }, false],
];
for (const [label, patch, allowed] of cases) {
  const input = copy({ ...baseline, ...patch }), original = copy(input);
  const generated = generateDaySchedule(input), day = reviewDaySchedule(input);
  assert.equal(generated.feasible !== false, allowed, `generator: ${label}`);
  assert.equal(day.feasible !== false, allowed, `review: ${label}`);
  const manual = validatePreviewDay({ ...day, coachId }, input);
  const accepted = checkScheduledBooking({ candidate: { ...booking, replacesBookingId: booking.id }, bookings: input.bookings, locks: input.locks, config: input.config, notBefore: 485, currentMinute: 485 });
  assert.equal(accepted.allowed, allowed, `booking: ${label}`);
  if (allowed) {
    assert.deepEqual(manual, [], `manual: ${label}`);
    assert.equal(day.blocks.filter(block => block.id === prep.id).length, 1);
    const expected = { ...input.locks[0], locked: true };
    assert.deepEqual(day.blocks.find(block => block.id === prep.id), expected);
    assert.equal(day.blocks.filter(block => block.source === 'online-preparation' || block.originalSource === 'online-preparation').length, 1);
    assert(day.open.some(range => range.start >= '09:00'), 'Future optimization remains available');
  } else {
    assert(day.issues.some(issue => issue.code === 'online-preparation'), label);
    assert(manual.some(message => message.includes('线上课前准备时间不足')), label);
  }
  assert.deepEqual(input, original, label);
}
// Flexible lunch cannot use the occupied remainder of existing preparation.
const lunchInput = { ...baseline, config: { ...config, lunch: { mode: 'flexible', start: '08:05', end: '08:10', duration: 5 } } };
const lunchDay = reviewDaySchedule(lunchInput);
assert.equal(lunchDay.feasible, false);
assert(lunchDay.issues.some(issue => issue.code === 'lunch'));
assert(lunchDay.alternatives.every(choice => choice.day.blocks.find(block => block.id === prep.id)?.start === prep.start));
// reservationLocks preserves machine-readable provenance, without touching storage.
const projected = reservationLocks({ locks: [], blocks: [{ ...prep, source: 'manual', originalSource: 'online-preparation' }] }, coachId, date);
assert.equal(projected[0].originalSource, 'online-preparation');

for (const minutes of [10, 15, 0]) {
  const { api } = createOwnerApp();
  const supply = { id: 'work', coachId, date, start: '08:00', end: '18:00', location: 'A', booked: false };
  api.fixture.installDraftSlots([{ ...supply, end: '08:05' }, { ...supply, id: 'later', start: '09:00' }, booking]);
  api.setSchedulingConfig(coachId, { ...config, workHoursSource: 'availability' });
  const planning = plain(api.readScheduleState().scheduling);
  api.fixture.installDraftPlanning({ ...planning, blocks: [prep] });
  assert(api.publishAvailabilityDraft().ok);
  api.setSchedulingConfig(coachId, { ...api.getSchedulingConfig(coachId), onlinePreparationMinutes: minutes });
  const now = new Date(`${date}T08:05:00`);
  const result = previewDay(api,coachId, date, api.getSchedulingConfig(coachId), now);
  assert.equal(result.input.currentMinute, 485);
  assert.equal(result.input.notBefore, 485);
  const lock = result.input.locks.find(block => block.id === prep.id);
  assert.equal(lock.source, 'manual');
  assert.equal(lock.originalSource, 'online-preparation');
  assert.deepEqual(plain(lock.relatedBookingIds), ['z']);
  assert.equal(result.day.feasible !== false, minutes !== 15);
  const acceptance = api.captureSchedulingOperation(coachId, { now }).checkBooking({ ...booking, replacesBookingId: booking.id });
  assert.equal(acceptance.allowed, minutes !== 15);
  if (minutes === 15) continue;
  assert(result.day.open.some(range => range.start >= '09:00'));
  assert.deepEqual(plain(validatePreviewDay(plain(result.day), plain(result.input))), []);
  api.applyAvailabilityOptimization(coachId, api.getSchedulingConfig(coachId), [result.day], { mode: 'dates', start: date, end: date });
  const state = api.readScheduleState();
  assert.deepEqual(plain(state.scheduling.blocks.filter(block => block.id === prep.id)), [prep]);
  assert.equal(state.scheduling.blocks.filter(block => block.source === 'online-preparation').length, 1);
  assert.deepEqual(plain(state.slots.find(slot => slot.id === booking.id)), booking);
}
console.log('Zoom existing preparation PASS: 15 pure generator/review/manual/booking cases; real runtime provenance, 10/15/0 owner apply and immutable booking/history occupancy.');
