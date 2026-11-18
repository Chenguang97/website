function candidates(api, coachId, date, source = "draft") {
  const rows = api.readSchedulingInputs(coachId, source, date == null ? null : { date }).slots;
  return date == null ? rows.filter(row => row.coachId === coachId) : rows;
}
import assert from 'node:assert/strict';
import { readExpected } from './fixtures/expected-values.mjs';
import { underlyingAvailabilitySupply } from '../js/domain/availability-timetable.mjs';
import { createOwnerApp, plain } from './fixtures/core-owner-harness.mjs';

const cases = readExpected(new URL('./fixtures/underlying-supply-expected.json', import.meta.url));
for (const { input, output } of cases) {
  const before = JSON.stringify(input);
  assert.deepEqual(underlyingAvailabilitySupply(...input), output);
  assert.equal(JSON.stringify(input), before);
}
const coachId = 'maya', date = '2035-01-08', scope = { mode: 'dates', start: date, end: date };
const range = (id, start, end, location) => ({ id, coachId, date, start, end, location, booked: false });
{
  const { api } = createOwnerApp();
  const a = range('a', '09:00', '10:00', 'Polar Ice Rink');
  const b = range('b', '10:00', '11:00', 'Arcadia Ice Arena');
  api.fixture.installDraftSlots([a, b]); assert(api.publishAvailabilityDraft().ok);
  const lower = { ...b, location: 'Zoom' }, upper = { ...b, location: a.location };
  assert(api.changeCoachOpenAvailability(coachId, [b], [lower], scope).ok);
  assert(api.changeCoachOpenAvailability(coachId, [a], [upper], scope, { replacements: [lower], restoreUnderlying: true }).ok);
  const model = api.readAvailabilityModel();
  api.addAvailabilityBlocks([{ id: 'unrelated', coachId, date, start: '17:00', end: '17:30' }]);
  assert.strictEqual(api.readAvailabilityModel(), model, 'Adding a constraint retains hidden draft layers');
  api.fixture.removeBlock('unrelated');
  assert.equal(api.readAvailabilityModel().overlays.length, 2);
  assert(api.changeCoachOpenAvailability(coachId, [upper], [range('next', '16:00', '17:00', a.location)], scope, { restoreUnderlying: true }).ok);
  assert(api.readScheduleState().slots.some(item => !item.booked && item.location === 'Zoom' && item.start === b.start && item.end === b.end));
}
{
  const { api } = createOwnerApp();
  api.fixture.installDraftSlots([range('source', '09:00', '10:00', 'Polar Ice Rink')]);
  api.fixture.installDraftBlocked([{ id: 'block', coachId, date, start: '09:15', end: '09:30' }]);
  assert(api.publishAvailabilityDraft().ok);
  const model = api.readAvailabilityModel();
  assert(!model.base.some(item => item.start < '09:30' && item.end > '09:15'));
  api.fixture.installDraftBlocked([{ ...api.readScheduleState().blockedExceptions[0], end: '09:21' }]);
  assert(api.readAvailabilityModel().base.some(item => item.start === '09:21' && item.end === '09:30'));
  assert.equal(api.readSchedulingInputs(coachId, 'draft', { date }).blocked[0].end, '09:21');
  assert(api.fixture.removeBlock('block').ok);
  const restored = api.readAvailabilityModel();
  assert(restored.base.some(item => item.start === '09:15' && item.end === '09:21'));
  assert.equal(api.readSchedulingInputs(coachId, 'draft', { date }).blocked.length, 0);
  assert.equal(plain(model.base).length, 2, 'The prior read remains unchanged');
}
{
  const { api } = createOwnerApp();
  api.fixture.installDraftSlots([range('source', '09:00', '10:00', 'Polar Ice Rink')]);
  assert(api.publishAvailabilityDraft().ok);
  const before = candidates(api,coachId, date, 'published');
  const lesson = api.getBookingLessonOptions(coachId).find(item => item.duration === 30);
  const booked = api.bookLesson({ slotId: 'source', lessonId: lesson.id, student: { name: 'Ada' }, location: 'Polar Ice Rink' }, new Date('2035-01-01T00:00:00Z'));
  assert(booked.ok);
  const after = candidates(api,coachId, date, 'published');
  assert.notStrictEqual(after, before);
  assert.equal(before[0].booked, false);
  assert(after.some(item => item.booked));
  assert(api.cancelBooking(booked.booking.id, { role: 'coach', name: 'Maya' }, new Date('2035-01-01T00:00:00Z')).ok);
  const cancelled = candidates(api,coachId, date, 'published');
  assert.notStrictEqual(cancelled, after);
  assert(cancelled.some(item => !item.booked && item.start === '09:00'));
}
console.log('Core candidates PASS: 20 frozen supply ordering cases, immutable inputs, blocked shrink/remove recovery, nested provenance retained, booking/cancellation index invalidation.');
