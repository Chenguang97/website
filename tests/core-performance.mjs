function candidates(api, coachId, date, source = "draft") {
  const rows = api.readSchedulingInputs(coachId, source, date == null ? null : { date }).slots;
  return date == null ? rows.filter(row => row.coachId === coachId) : rows;
}
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createOwnerApp, plain } from './fixtures/core-owner-harness.mjs';
import { buildOpenAvailabilityCandidate, buildOptimizationCandidate } from '../js/domain/availability-candidates.mjs';
import { createAvailabilityDraft } from '../js/domain/availability-draft.mjs';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';

const { api, bulkSerializations } = createOwnerApp();
const slots = [];
for (const coachId of ['maya', 'alex', 'third']) for (let day = 0; day < 301; day++) {
  const date = new Date(Date.UTC(2035, 0, 1 + day)).toISOString().slice(0, 10);
  for (let index = 0; index < 20; index++) {
    const minute = 540 + index * 15;
    const time = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
    slots.push({ id: `${coachId}-${day}-${index}`, coachId, date, start: time(minute), end: time(minute + 15), location: 'Polar Ice Rink', booked: false });
  }
}
assert.equal(slots.length, 18060);
api.fixture.installDraftSlots(slots);
assert(api.publishAvailabilityDraft().ok);
const date = '2035-01-08';
const context = api.captureSchedulingContext('maya', 'published', new Date('2035-01-01T00:00:00Z'), { date });
assert.equal(context.slots.length, 20);
assert.equal(candidates(api,'maya', null, 'published').length, 6020);
assert.equal(candidates(api,'unknown', date, 'published').length, 0);
assert.equal(candidates(api,'alex', date, 'draft').length, 20);
const source = context.slots[0];
assert(api.canFitLessonFromSlot(source, 30, { source: "published" }));
const snapshot = api.readScheduleState();
const model = api.readAvailabilityModel();
const before = bulkSerializations(), revision = api.readScheduleRevision();
const start = performance.now();
for (let index = 0; index < 3000; index++) {
  assert.strictEqual(api.readScheduleState(), snapshot);
  assert.strictEqual(api.readAvailabilityModel(), model);
  assert(api.canFitLessonFromSlot(source, 30, { source: "published" }));
  assert(!api.slotOverlapsBlockedException(source, { source: "published" }));
}
const warmMs = performance.now() - start;
assert.equal(bulkSerializations(), before, 'Warm reads never serialize full slot arrays');
assert.equal(api.readScheduleRevision(), revision);
api.receivePublishedSchedule({ slots: snapshot.publishedSlots.map((slot, index) => index === 0 ? { ...slot, unknown: { changed: true } } : slot), scheduling: snapshot.publishedScheduling, blockedExceptions: snapshot.publishedBlockedExceptions });
assert.notStrictEqual(api.readScheduleState(), snapshot);
const replacements = plain(slots.slice(0, 3));
api.fixture.installDraftSlots(replacements);
replacements[0].end = '24:00';
assert.equal(api.readScheduleState().slots[0].end, '09:15', 'Owner replacement detaches input');

// Pure candidates share no mutable input transforms. ID/date dependencies are
// explicit and bookings/unknown planning metadata survive both builders.
const coachId = 'maya';
const booking = { id: 'booked', coachId, date, start: '10:00', end: '10:30', location: 'Polar Ice Rink', booked: true, status: 'Booked', lessonPrice: 123 };
const open = { id: 'open', coachId, date, start: '09:00', end: '11:00', location: 'Polar Ice Rink', booked: false };
const planning = { configs: {}, locks: [], blocks: [], dateOverrides: [], templates: [], suggestions: [], unknown: { preserve: true } };
const inputs = { slots: [open, booking], planning, model: createAvailabilityDraft([open]), coachId, scope: { mode: 'dates', start: date, end: date } };
const expected = structuredClone(inputs);
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
freeze(inputs);
let id = 0;
const candidate = buildOpenAvailabilityCandidate({ ...inputs, plan: { removed: [open], added: [{ ...open, start: '12:07', end: '13:08' }] }, lesson: { id: 'lesson', name: 'Lesson', duration: 15, price: 80 }, createId: () => `id-${++id}`, addDays: () => { throw new Error('Date arithmetic unused for a single date'); } });
assert.deepEqual(inputs, expected);
assert.deepEqual(candidate.slots.find(item => item.booked), booking);
const config = createSchedulingConfig(['Polar Ice Rink']); config.lunch.mode = 'none';
const optimized = buildOptimizationCandidate({ ...inputs, config, days: [{ date, open: [], blocks: [], notBefore: 0 }], profile: { lessonOptions: [] }, blocked: [], createId: () => `id-${++id}` });
assert.deepEqual(inputs, expected);
assert.deepEqual(optimized.slots.find(item => item.booked), booking);
assert.deepEqual(optimized.planning.unknown, planning.unknown);
console.log(`Core performance PASS: 18,060 records, 20 day candidates, 3,000 paired warm rule checks ${warmMs.toFixed(1)}ms; zero full-slot serializations on warm reads; pure candidates immutable.`);

// Keep the full data set and real 30-entry mixed history limit. Moves copy the
// changed ranges/containers, while source supply and published facts stay shared.
api.fixture.installDraftSlots(slots);
assert(api.publishAvailabilityDraft().ok);
const fullPublished = api.readScheduleState().publishedSlots;
const fullBase = api.readAvailabilityModel().base;
const untouched = fullPublished.find(slot => slot.coachId === 'third');
let moving = candidates(api,'maya', date).find(slot => slot.start === '09:00');
const serializationsBeforeEdits = bulkSerializations();
for (let index = 0; index < 36; index++) {
  const start = index % 2 ? '17:00' : '16:00';
  const end = index % 2 ? '17:15' : '16:15';
  const result = api.changeCoachOpenAvailability('maya', [moving], [{ ...moving, start, end }], { mode: 'dates', start: date, end: date }, { restoreUnderlying: true });
  assert(result.ok, JSON.stringify(result));
  moving = candidates(api,'maya', date).find(slot => slot.start === start);
  assert(moving);
  assert.strictEqual(api.readAvailabilityModel().base, fullBase);
  assert.strictEqual(api.readScheduleState().slots.find(slot => slot.id === untouched.id), untouched);
}
const history = api.fixture.inspect().undoStack;
assert.equal(history.length, 30);
assert.equal(new Set(history.map(item => item.publishedSlots)).size, 1);
assert.strictEqual(history[0].publishedSlots, fullPublished);
assert.equal(new Set(history.map(item => item.availabilityModel.base)).size, 1);
assert.equal(bulkSerializations(), serializationsBeforeEdits, 'Capturing and recording full histories never serializes the source or published arrays');
assert.equal(new Set(history.flatMap(item => item.slots.filter(slot => slot.coachId === 'third'))).size, 6020, 'Unchanged coach records are shared across all retained edits');
console.log('History sharing PASS: 18,060 slots, 36 real moves, 30 retained entries; one published array, one source base, unchanged records shared, zero bulk capture serializations.');
