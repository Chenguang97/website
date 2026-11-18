import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from "./fixtures/owner-build.mjs";
const { outputFiles } = await build({ stdin: { contents: `
export * from './js/core/state.js';
export * from './js/core/availability-operations.js';
export * from './js/core/bookings.js';
export * from './js/core/booking-undo.js';
export * from './js/core/scheduling-rules.js';
export { optimizationContextInput } from './js/domain/scheduling-context.mjs';
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'api' });
const date = '2035-01-08', coachId = 'maya', a = 'Polar Ice Rink', b = 'Arcadia Ice Arena';
const key = 'ice-skating-coach-booking-slots-v12';
const plain = value => JSON.parse(JSON.stringify(value));
const slot = (id, start, end, location = a, extra = {}) => ({ id, coachId, date, start, end, location, availabilityLocation: location, booked: false, custom: { kept: id }, ...extra });
const time = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const scope = { mode: 'dates', start: date, end: date };
function app(supply) {
  const stored = new Map([[key, '[]']]); let failure = false;
  const context = vm.createContext({ URL, URLSearchParams, console: { warn() {}, error() {} }, localStorage: {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => { if (failure) throw new Error('quota'); stored.set(key, value); },
    removeItem: key => stored.delete(key),
  } });
  vm.runInContext(outputFiles[0].text, context); // Deliberately no structuredClone global.
  const api = context.api;
  api.fixture.installDraftSlots(supply);
  api.fixture.installDraftPlanning({ ...plain(api.fixture.inspect().scheduling), templates: [], dateOverrides: [], locks: [], blocks: [], suggestions: [], customPlanning: { retained: true } });
  assert(api.publishAvailabilityDraft().ok);
  return { api, stored, fail(value) { failure = value; } };
}
const visible = (api, start, end, location) => api.readScheduleState().slots.some(item => !item.booked && item.date === date && item.location === location && item.start <= start && item.end >= end);
{
  const original = slot('original', '09:00', '09:15');
  const targets = Array.from({ length: 36 }, (_, index) => slot(`target-${index}`, time(600 + index * 15), time(615 + index * 15), b));
  const foreign = slot('foreign', '10:00', '23:00', b, { coachId: 'other' });
  const { api, stored, fail } = app([original, ...targets, foreign]);
  let source = original;
  for (let index = 0; index < 36; index++) {
    const next = { ...targets[index], location: a };
    const result = api.changeCoachOpenAvailability(coachId, [source], [next], scope, { replacements: [targets[index]], restoreUnderlying: true });
    assert.equal(result.ok, true, `${index}: ${JSON.stringify(result)}`);
    if (index) assert(visible(api, source.start, source.end, b), `Move ${index} restores the covered B layer`);
    source = next;
  }
  assert.equal(api.fixture.inspect().undoStack.length, 30);
  assert.equal(api.readAvailabilityModel().overlays.length, 1, 'The move identity is not an undo record');
  assert(!visible(api, original.start, original.end, a), 'Original source remains removed');
  assert.deepEqual(plain(api.readScheduleState().slots.find(item => item.id === 'foreign')), foreign);
  const before = JSON.stringify(api.readScheduleState()), modelBefore = JSON.stringify(api.readAvailabilityModel()), history = JSON.stringify(api.fixture.inspect().undoStack);
  fail(true);
  const failed = api.publishAvailabilityDraft();
  assert.equal(failed.ok, false); assert.equal(failed.reason, 'storage'); assert.equal(failed.persistence.persisted, false);
  assert.equal(JSON.stringify(api.readScheduleState()), before);
  assert.equal(JSON.stringify(api.readAvailabilityModel()), modelBefore);
  assert.equal(JSON.stringify(api.fixture.inspect().undoStack), history);
  assert(api.undoAvailabilityDraft().ok);
  assert(visible(api, source.start, source.end, b), 'Undo restores the immediately preceding target underlay after history truncation');
  const afterUndo = JSON.stringify(api.readScheduleState()), undoHistory = JSON.stringify(api.fixture.inspect().undoStack);
  assert(!api.publishAvailabilityDraft().ok);
  assert.equal(JSON.stringify(api.readScheduleState()), afterUndo); assert.equal(JSON.stringify(api.fixture.inspect().undoStack), undoHistory);
  fail(false);
  assert(api.publishAvailabilityDraft().ok);
  assert.equal(api.fixture.inspect().undoStack.length, 0);
  assert.equal(api.fixture.isAvailabilityDirty(), false);
  const serialized = stored.get(key);
  assert(!serialized.includes('provenance') && !serialized.includes('overlayId') && !serialized.includes('availabilityModel'));
  assert(JSON.parse(serialized).version === 2);
}
{
  const initial = [slot('bookable', '08:00', '09:00'), slot('edit', '14:07', '15:08', b), slot('midnight', '23:07', '24:00')];
  const { api, fail } = app(initial);
  assert(api.changeCoachOpenAvailability(coachId, [initial[1]], [{ ...initial[1], location: a }], scope).ok);
  const snapshot = api.fixture.captureAvailability();
  const lesson = api.getBookingLessonOptions(coachId).find(item => item.duration === 30);
  const booked = api.bookLesson({ slotId: 'bookable', lessonId: lesson.id, student: { name: 'Ada' }, location: a }, new Date('2035-01-01T00:00:00Z'));
  assert(booked.ok, JSON.stringify(booked));
  assert.equal(booked.booking.lessonPrice, lesson.price);
  assert(visible(api, '14:07', '15:08', a));
  assert.equal(api.readScheduleState().publishedSlots.find(item => item.id === 'edit').location, b);
  assert(api.readAvailabilityModel().base.some(range => range.start === '08:00' && range.location === a), 'Consumed source survives a published booking');
  assert.equal(api.readScheduleState().scheduling.customPlanning.retained, true);
  // Restoring an older availability draft must still receive the later booking.
  api.fixture.restoreAvailability(snapshot);
  assert(api.readScheduleState().slots.some(item => item.booked && item.id === booked.booking.id));
  assert(!api.readScheduleState().slots.some(item => !item.booked && item.start < '08:30' && item.end > '08:00'));
  const cancelled = api.cancelBooking(booked.booking.id, { role: 'coach', name: 'Maya' }, new Date('2035-01-01T00:00:00Z'));
  assert(cancelled.ok); assert(visible(api, '08:00', '08:30', a));
  assert(visible(api, '14:07', '15:08', a));
  const undoBefore = JSON.stringify(api.fixture.inspect().undoStack), stateBefore = JSON.stringify(api.readScheduleState());
  fail(true); assert.equal(api.undoLatestBookingChange().ok, false);
  assert.equal(JSON.stringify(api.readScheduleState()), stateBefore); assert.equal(JSON.stringify(api.fixture.inspect().undoStack), undoBefore);
  fail(false); assert(api.undoLatestBookingChange().ok);
  assert(api.readScheduleState().publishedSlots.some(item => item.id === booked.booking.id && item.status === 'Booked'));
  // A later modification of the same booking prevents undoing an older fact.
  const oldUndo = api.fixture.inspect().undoStack.at(-1);
  assert(api.updateBookingStudent(booked.booking.id, { name: 'Changed' }, new Date('2035-01-01T00:00:00Z')).ok);
  assert.equal(api.restoreBookingUndo(oldUndo).ok, false);
  assert(visible(api, '23:07', '24:00', a));
  const read = api.readScheduleState(); assert(Object.isFrozen(read.slots));
  assert.throws(() => read.slots.push(initial[0]), error => error.name === 'TypeError');
  const model = api.readAvailabilityModel(); assert(Object.isFrozen(model.base));
}
{
  const original = slot('a', '09:07', '10:08'), target = slot('b', '10:08', '11:09', b);
  const { api } = app([original, target]);
  assert(api.changeCoachOpenAvailability(coachId, [original], [{ ...target, location: a }], scope, { replacements: [target], restoreUnderlying: true }).ok);
  const partial = { ...target, start: '10:08', end: '10:31', location: a };
  assert(api.changeCoachOpenAvailability(coachId, [partial], [slot('next', '16:01', '16:24')], scope, { restoreUnderlying: true }).ok);
  assert(visible(api, '10:08', '10:31', b)); assert(visible(api, '10:31', '11:09', a));
  api.fixture.addLock({ coachId, date, start: '17:00', end: '17:30', kind: 'rest' });
  const before = JSON.stringify(api.readScheduleState());
  assert.equal(api.addCoachOpenAvailability(coachId, [slot('locked', '17:07', '17:20')], scope).ok, false);
  assert.equal(JSON.stringify(api.readScheduleState()), before);
  const context = api.captureSchedulingContext(coachId, 'draft', new Date(`${date}T09:15:01`));
  const input = api.optimizationContextInput(context, coachId, date);
  assert(input.notBefore >= 556, 'Direct context call has an explicit captured same-day clock');
  api.setPlanningPreviewDraft({ config: context.config, scope, basis: 'basis', days: [{ date, open: [], blocks: [], alternatives: [], input, notBefore: input.notBefore }] });
  assert(Object.isFrozen(api.readPlanningPreview().days));
  assert(api.choosePlanningPreviewDay(date, 'skip').ok);
  assert.equal(api.readPlanningPreview().days[0].excluded, true);
  api.cancelAvailabilityDraft();
  assert.equal(api.readPlanningPreview(), null);
  assert(visible(api, original.start, original.end, a));
}
{
  const dates = [date, '2035-01-15', '2035-01-22'];
  const supply = dates.flatMap((day, index) => [slot(`weekly-${index}`, '09:00', '11:00', a, { date: day })]);
  const { api } = app(supply);
  const override = { id: 'special', coachId, date, start: '09:30', end: '10:00', location: b, source: 'manual', kind: 'open' };
  api.fixture.installDraftSlots([slot('early', '09:00', '09:30'), slot('special-slot', '09:30', '10:00', b), slot('late', '10:00', '11:00'), ...supply.slice(1)]);
  api.fixture.installDraftPlanning({ ...plain(api.fixture.inspect().scheduling), templates: [{ id: 'week', coachId, effectiveFrom: date, effectiveUntil: dates.at(-1), workWeek: [{ weekday: 0, start: '09:00', end: '11:00', location: a }] }], dateOverrides: [override] });
  assert(api.publishAvailabilityDraft().ok);
  assert(api.readAvailabilityModel().base.some(range => range.location === a && range.start <= '09:30' && range.end >= '10:00'), 'Published manual override retains its explicit weekly base');
  const result = api.changeCoachOpenAvailability(coachId, [{ date, start: '09:00', end: '11:00', location: a }], [{ date, start: '12:00', end: '14:00', location: a }], { mode: 'weekly', start: date, end: dates.at(-1) }, { preserveProtected: true });
  assert(result.ok, JSON.stringify(result));
  assert(visible(api, '09:30', '10:00', b), 'Weekly edit does not overwrite the single-date exception');
  for (const day of dates) assert(api.readScheduleState().slots.some(range => range.date === day && range.location === a && range.start === '12:00' && range.end === '14:00'));
  assert.equal(api.readScheduleState().scheduling.dateOverrides.find(item => item.id === override.id).location, b);
}
{
  const original = slot('nested-a', '09:00', '10:00'), target = slot('nested-b', '10:00', '11:00', b);
  const { api } = app([original, target]);
  const lower = { ...target, location: 'Zoom' };
  assert(api.changeCoachOpenAvailability(coachId, [target], [lower], scope).ok);
  const upper = { ...target, location: a };
  assert(api.changeCoachOpenAvailability(coachId, [original], [upper], scope, { replacements: [lower], restoreUnderlying: true }).ok);
  assert.equal(api.readAvailabilityModel().overlays.length, 2, 'Destination replacement cannot take over the destination overlay identity');
  assert(api.changeCoachOpenAvailability(coachId, [upper], [slot('elsewhere', '16:00', '17:00')], scope, { restoreUnderlying: true }).ok);
  assert(visible(api, '10:00', '11:00', 'Zoom'), 'Vacating the upper overlay restores the lower unpublished Zoom layer, not published B');
}
{
  const { api } = app([slot('open', '09:00', '10:00')]);
  assert(api.addAvailabilityBlocks([{ id: 'blocked', coachId, date, start: '09:07', end: '09:21' }]).ok);
  const changes = api.readAvailabilityChanges();
  assert(changes.dirty && changes.blockExceptionIds.includes('blocked'));
  assert(changes.blockedCellKeys.length > 0);
  assert(Object.isFrozen(changes.addedSlotIds));
  assert(Object.isFrozen(api.readProfileState(coachId).saved));
  assert(api.undoAvailabilityDraft().ok);
  assert.equal(api.readAvailabilityChanges().dirty, false);
}
console.log('Availability state PASS: actual owner operations, 36 covered moves/30 history cap, partial layers, independent coach, publication failure/retry, undo failure, booking/release/rebase, minute/24:00/locks, immutable reads and VM without structuredClone.');
