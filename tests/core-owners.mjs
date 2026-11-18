import vm from 'node:vm';
import path from 'node:path';
import { build } from "./fixtures/owner-build.mjs";
import assert from 'node:assert/strict';
import { createOwnerApp, plain, slotKey } from './fixtures/core-owner-harness.mjs';
import { profileStorageKey } from '../js/core/config.js';
import { differentRecords } from '../js/domain/record-differences.mjs';

const coachId = 'maya', date = '2035-01-08';
const slot = { id: 'source', coachId, date, start: '09:00', end: '10:00', location: 'Polar Ice Rink', booked: false, unknown: { retained: 1 } };
{
  const { api, failures } = createOwnerApp();
  api.fixture.installDraftSlots([slot, { ...slot, id: 'booked', start: '12:00', end: '12:30', booked: true, status: 'Booked', lessonPrice: 80 }]);
  assert(api.publishAvailabilityDraft().ok);
  const initial = api.readProfileState(coachId);
  assert.equal(api.fixture.inspect().coachProfileDraft, null, 'Reading never creates a draft');
  assert.strictEqual(api.readProfileState(coachId), initial);
  assert.strictEqual(initial.effective, initial.saved);
  const candidate = { ...plain(initial.saved), unknown: { values: [1, 2] }, bio: 'edited' };
  assert(api.replaceCoachProfileDraft(coachId, candidate).ok);
  candidate.unknown.values.push(3);
  const editing = api.readProfileState(coachId);
  assert.deepEqual(plain(editing.draft.unknown), { values: [1, 2] });
  assert.equal(editing.dirty, true);
  assert.equal(editing.saved.bio, initial.saved.bio);
  assert(Object.isFrozen(editing.draft.unknown.values));
  assert.equal(api.replaceCoachProfileDraft('another', candidate).reason, 'owner');
  assert.equal(api.readProfileState('another').dirty, false);
  api.fixture.recordHistory({ type: 'booking', marker: 'preserved' });
  const autofill = plain(editing.effective);
  autofill.lessonOptions[0].price = 321;
  assert(api.checkpointCoachProfileDraft(coachId, autofill).changed);
  const length = api.fixture.inspect().undoStack.length;
  assert.equal(api.checkpointCoachProfileDraft(coachId, autofill).changed, false);
  assert.equal(api.fixture.inspect().undoStack.length, length);
  const draft = api.readProfileState(coachId), history = JSON.stringify(api.fixture.inspect().undoStack);
  const beforeSchedule = api.readScheduleState();
  failures.add(profileStorageKey);
  const failed = api.publishCoachProfileDraft(coachId, autofill);
  assert.equal(failed.ok, false); assert.equal(failed.persistence.persisted, false);
  assert.strictEqual(api.readProfileState(coachId), draft);
  assert.equal(JSON.stringify(api.fixture.inspect().undoStack), history);
  assert.strictEqual(api.readScheduleState(), beforeSchedule, 'Failed profile persistence does not invalidate unchanged business reads');
  failures.clear();
  assert(api.undoCoachProfileDraft(coachId).ok);
  assert.equal(api.readProfileState(coachId).effective.lessonOptions[0].price, editing.effective.lessonOptions[0].price);
  assert(api.checkpointCoachProfileDraft(coachId, autofill).ok);
  const config = api.captureSchedulingContext(coachId).config;
  const success = api.publishCoachProfileDraft(coachId, autofill);
  assert(success.ok && success.persistence.persisted);
  assert.equal(api.readProfileState(coachId).draft, null);
  assert.equal(api.readProfileState(coachId).dirty, false);
  assert.equal(api.readProfileState(coachId).saved.lessonOptions[0].price, 321);
  assert.equal(api.readScheduleState().slots.find(item => item.id === 'booked').lessonPrice, 80, 'Published lesson history is never repriced');
  assert.notStrictEqual(api.captureSchedulingContext(coachId).config, config);
  assert.equal(api.fixture.inspect().undoStack.length, 1, 'Only profile history clears on profile save');
  assert.equal(api.fixture.inspect().undoStack[0].type, 'booking');
  assert(api.replaceCoachProfileDraft(coachId, { ...autofill, bio: 'discard me' }).ok);
  api.recordCoachProfileUndo();
  assert(api.discardCoachProfileDraft(coachId).ok);
  assert.equal(api.readProfileState(coachId).draft, null);
  assert.equal(api.fixture.inspect().undoStack.length, 1);
}
{
  const { api } = createOwnerApp();
  const input = [plain(slot)];
  api.fixture.installDraftSlots(input);
  input[0].unknown.retained = 999;
  assert(api.publishAvailabilityDraft().ok);
  const read = api.readScheduleState(), selected = api.readScheduleState({ coachId, date });
  assert.strictEqual(api.readScheduleState(), read);
  assert.strictEqual(api.readScheduleState({ coachId, date }), selected);
  assert.equal(read.slots[0].unknown.retained, 1);
  assert(Object.isFrozen(read.slots[0].unknown));
  const context = api.captureSchedulingContext(coachId, 'draft', new Date('2035-01-01T09:15:01Z'), slot);
  assert.strictEqual(context.slots, selected.slots);
  const before = api.readScheduleRevision();
  for (let index = 0; index < 100; index++) api.readScheduleState();
  assert.equal(api.readScheduleRevision(), before, 'Reads do not increment owner revision');

  assert.equal('state' in api, false);
  assert.equal('replaceSlots' in api, false);
  const model = api.readAvailabilityModel();
  assert.throws(() => { read.slots[0].end = '11:00'; }, TypeError);
  api.fixture.installDraftSlots([{ ...read.slots[0], unknown: { retained: 2 }, end: '11:00' }]);
  const updated = api.readScheduleState();
  assert.notStrictEqual(updated, read);
  assert.equal(read.slots[0].unknown.retained, 1);
  assert.equal(updated.slots[0].unknown.retained, 2);
  assert.equal(updated.publishedSlots[0].end, '10:00');
  assert.notStrictEqual(api.readAvailabilityModel(), model, 'Explicit replacement invalidates model');
  assert(api.readAvailabilityModel().base.some(item => item.end === '11:00'));
  const modelAfter = api.readAvailabilityModel();
  api.setSchedulingConfig(coachId, { ...api.getSchedulingConfig(coachId), sameRinkGap: 13 });
  assert.strictEqual(api.readAvailabilityModel(), modelAfter, 'Rule settings do not erase edit provenance');
  const nextContext = api.captureSchedulingContext(coachId, 'draft', new Date('2035-01-01T09:15:01Z'), slot);
  assert.equal(nextContext.config.sameRinkGap, 13);
  assert.notStrictEqual(nextContext.config, context.config);
  assert.equal(nextContext.slots[0].end, '11:00');
  assert.equal(api.captureSchedulingContext(coachId, 'published', new Date(), slot).slots[0].end, '10:00');
  assert(api.readAvailabilityChanges().addedSlotIds.includes(slot.id));
  assert.throws(() => selected.slots.push(slot), error => error.name === 'TypeError');
}
{
  for (const resource of ['profiles', 'schedule', 'none']) {
    const { api, failures, stored, calls } = createOwnerApp();
    api.fixture.installDraftSlots([slot]); assert(api.publishAvailabilityDraft().ok);
    const envelope = JSON.parse(stored.get(slotKey)); envelope.unknownEnvelope = { retained: true };
    stored.set(slotKey, JSON.stringify(envelope));
    api.fixture.installDraftPlanning({ ...api.readScheduleState().scheduling, unknownPlanning: { retain: 'reset' } });
    api.addAvailabilityBlocks([{ id: 'kept-block', coachId, date, start: '14:00', end: '14:30' }]);
    api.fixture.installRequests([{ id: 'kept-request', custom: 1 }]);
    api.replaceCoachProfileDraft(coachId, { ...plain(api.readProfileState(coachId).saved), bio: 'draft' });
    api.recordCoachProfileUndo();
    const scheduleBefore = stored.get(slotKey), count = calls.length;
    if (resource !== 'none') failures.add(resource === 'profiles' ? profileStorageKey : slotKey);
    const result = api.resetDemoApplicationData();
    assert.equal(result.atomic, false);
    assert.equal(result.resetApplied, true);
    assert.equal(result.ok, resource === 'none');
    assert.equal(result.resources.profiles.attempted, true);
    assert.equal(result.resources.schedule.attempted, resource !== 'profiles');
    assert.equal(api.readProfileState(coachId).draft, null);
    assert.equal(api.fixture.inspect().undoStack.length, 0);
    assert.equal(api.readScheduleState().scheduling.unknownPlanning.retain, 'reset');
    assert(api.readScheduleState().blockedExceptions.some(item => item.id === 'kept-block'));
    assert.equal(api.readScheduleState().bookingRequests[0].id, 'kept-request');
    assert.equal(calls[count], profileStorageKey, 'Reset preserves profiles-before-schedule write order');
    if (resource === 'profiles') assert.equal(calls.length, count + 1);
    if (resource !== 'none') assert.equal(stored.get(slotKey), scheduleBefore);
    else assert.equal(JSON.parse(stored.get(slotKey)).unknownEnvelope.retained, true);
  }
}
{
  const draft = [{ id: 1, extra: null }, { id: 1, extra: null }, { b: 1, a: undefined }];
  const saved = [{ id: 1 }, { b: 1 }, { a: 1, b: 2 }, { b: 2, a: 1 }];
  assert.deepEqual(differentRecords(draft, saved), [draft[0], draft[1], saved[0], saved[2], saved[3]], "Duplicate output order, null/undefined and JSON key order remain significant");
  assert.deepEqual(differentRecords([{ a: 1 }], [{ a: 1 }, { a: 1 }]), []);
}
{
  const { api } = createOwnerApp();
  api.fixture.installDraftSlots([slot]); assert(api.publishAvailabilityDraft().ok);
  const clock = new Date('2035-01-01T09:15:01Z');
  const operation = api.captureSchedulingOperation(coachId, { source: 'published', now: clock });
  clock.setFullYear(2050);
  assert(operation.canFit(slot, 30));
  api.receivePublishedSchedule({ slots: [{ ...slot, booked: true, status: 'Booked', lessonPrice: 77 }], scheduling: plain(api.readScheduleState().publishedScheduling), blockedExceptions: [] });
  assert(operation.canFit(slot, 30), 'An operation remains on its captured facts');
  const next = api.captureSchedulingOperation(coachId, { source: 'published' });
  assert.equal(next.canFit(slot, 30), false);
  assert.notEqual(next.revision, operation.revision);
  assert.equal(operation.optimizationInput(date).notBefore, 0, 'Clock capture is detached from the supplied Date');
  assert.throws(() => operation.canFit({ ...slot, coachId: 'other' }, 30), error => error.name === 'TypeError');
  assert(Object.isFrozen(operation.coveredSlots(slot, 30)));
  api.fixture.configureHistoryLimit(3);
  api.fixture.recordHistory({ type: 'booking' });
  api.fixture.recordHistory({ type: 'availability' });
  api.recordCoachProfileUndo();
  api.recordCoachProfileUndo();
  assert.equal(api.fixture.inspect().undoStack.length, 3);
  assert.equal(api.fixture.inspect().undoStack[0].type, 'availability');
  assert.equal(api.undoCoachProfileDraft('other').reason, 'owner');
  assert.equal(api.fixture.inspect().undoStack.length, 3);
}
{
  const dataStore = path.resolve('js/core/data-store.js');
  const result = await build({ stdin: { contents: `export * from './js/core/state.js';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'api', plugins: [{ name: 'profile-throw-contract', setup(plugin) {
    plugin.onResolve({ filter: /data-store\.js$/ }, args => args.importer.endsWith('/js/core/state.js') ? { path: 'throwing-store', namespace: 'fixture' } : undefined);
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `export { persistSchedule, persistBookingRequests, getLastStorageRecoveryMessage } from ${JSON.stringify(dataStore)}; export function persistProfiles() { throw new Error('unexpected profile write'); }`, resolveDir: process.cwd() }));
  } }] });
  const context = vm.createContext({ URL, URLSearchParams, console: { warn() {}, error() {} }, localStorage: { getItem: key => key === slotKey ? '[]' : null, setItem() {}, removeItem() {} } });
  vm.runInContext(result.outputFiles[0].text, context);
  const api = context.api, candidate = plain(api.readProfileState(coachId).saved);
  candidate.bio = 'pending'; api.checkpointCoachProfileDraft(coachId, candidate);
  const before = api.readProfileState(coachId), history = JSON.stringify(api.fixture.inspect().undoStack);
  assert.throws(() => api.publishCoachProfileDraft(coachId, candidate), /unexpected profile write/);
  assert.strictEqual(api.readProfileState(coachId), before);
  assert.equal(JSON.stringify(api.fixture.inspect().undoStack), history);
}
{
  const { api } = createOwnerApp(); api.fixture.installDraftSlots([slot]);
  const before = api.readScheduleState();
  assert.throws(() => { before.slots[0].unknown.retained = 5; }, TypeError);
  assert.throws(() => Object.defineProperty(before.slots[0], 'locked', { value: {} }), TypeError);
  const input = Object.freeze([{ ...slot, unknown: { retained: 6 } }]);
  api.fixture.installDraftSlots(input);
  input[0].unknown.retained = 99;
  assert.equal(api.readScheduleState().slots[0].unknown.retained, 6);
  assert.equal(before.slots[0].unknown.retained, 1);

}
{
  const { api } = createOwnerApp();
  api.fixture.installDraftSlots([slot]);
  assert(api.publishAvailabilityDraft().ok);
  const snapshot = plain(api.fixture.captureAvailability());
  api.fixture.recordAvailability(snapshot);
  snapshot.slots[0].unknown.retained = 99;
  snapshot.availabilityModel.base[0].unknown.retained = 99;
  api.fixture.installDraftSlots([{ ...slot, end: '11:00' }]);
  assert(api.undoAvailabilityDraft().ok);
  assert.equal(api.readScheduleState().slots[0].unknown.retained, 1);
  assert.equal(api.readAvailabilityModel().base[0].unknown.retained, 1);
  const revision = api.readScheduleRevision();
  const preview = { basis: 'fixture', days: [{ date, excluded: false, open: [{ ...slot }] }] };
  api.setPlanningPreviewDraft(preview);
  preview.days[0].open[0].end = '24:00';
  const before = api.readPlanningPreview();
  assert.equal(before.days[0].open[0].end, '10:00');
  assert(Object.isFrozen(before.days[0].open[0]));
  assert(api.choosePlanningPreviewDay(date, 'skip').ok);
  assert.equal(before.days[0].excluded, false);
  assert.equal(api.readPlanningPreview().days[0].excluded, true);
  assert.equal(api.readScheduleRevision(), revision, 'Preview choices do not change scheduling facts');
}
console.log('Core owners PASS: profile draft/checkpoint/undo/failure/retry, immutable cached reads and explicit invalidation, source isolation, reset resource outcomes/order, JSON signature equivalence.');
