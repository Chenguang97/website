import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from './fixtures/owner-build.mjs';
import { createOwnerApp, plain } from './fixtures/core-owner-harness.mjs';
import { profileStorageKey } from '../js/core/config.js';

const coach = 'maya';
function edit(api, patch, id = coach) {
  assert.equal(api.checkpointCoachProfileDraft(id, { ...plain(api.readProfileState(id).effective), ...patch }).ok, true);
}
function history(api, type = 'coach-profile', id = coach) {
  return api.fixture.inspect().undoStack.filter(row => row.type === type && (type !== 'coach-profile' || row.coachId === id));
}
function seedUnknown(api) {
  const profiles = plain(api.fixture.inspect().coachProfiles);
  profiles[coach] = { ...plain(api.readProfileState(coach).saved), unknown: { keep: [1, 2] } };
  api.fixture.installProfiles(profiles);
}
{
  const { api } = createOwnerApp(); seedUnknown(api);
  const base = api.readProfileState(coach).saved;
  edit(api, { bio: 'A1' }); edit(api, { travelConditions: 'B1' });
  api.recordBookingUndo(api.readScheduleState().publishedSlots);
  edit(api, { bio: 'A2' }); api.recordAvailabilityUndo();
  edit(api, { travelConditions: 'B2' }); edit(api, { travelConditions: 'B3' });
  const others = api.fixture.inspect().undoStack.filter(row => row.type !== 'coach-profile');
  const candidate = { ...plain(api.readProfileState(coach).effective), bio: 'A validated', travelConditions: 'not submitted', unknown: { notSubmitted: true } };
  const fields = ['bio', 'bio'];
  const receipt = api.publishCoachProfileFields(coach, candidate, fields);
  assert.equal(receipt.ok, true); assert.equal(receipt.remainingDirty, true);
  assert.equal(receipt.profile.bio, 'A validated'); assert.equal(receipt.profile.travelConditions, base.travelConditions);
  assert.deepEqual(plain(receipt.profile.unknown), { keep: [1, 2] });
  assert.equal(api.readProfileState(coach).draft.travelConditions, 'B3');
  assert.equal(history(api).length, 3, 'All three B undo transitions survive; A-only/duplicate steps disappear');
  assert.deepEqual(api.fixture.inspect().undoStack.filter(row => row.type !== 'coach-profile'), others);
  for (const row of others) assert(api.fixture.inspect().undoStack.includes(row), 'Other history records share original immutable identities');
  candidate.bio = 'mutated'; fields.push('travelConditions'); candidate.unknown.notSubmitted = false;
  assert.equal(receipt.profile.bio, 'A validated'); assert(Object.isFrozen(receipt.profile.unknown.keep));
  for (const expected of ['B2', 'B1', base.travelConditions]) {
    assert.equal(api.undoCoachProfileDraft(coach).ok, true);
    assert.equal(api.readProfileState(coach).effective.travelConditions, expected);
    assert.equal(api.readProfileState(coach).effective.bio, 'A validated', 'Saved A never rolls back');
  }
  assert.equal(api.readProfileState(coach).dirty, false);
  assert.equal(api.undoCoachProfileDraft(coach).reason, 'empty');
  assert.deepEqual(api.fixture.inspect().undoStack.filter(row => row.type !== 'coach-profile'), others);
}
{
  const { api, failures, stored } = createOwnerApp(); seedUnknown(api);
  edit(api, { bio: 'A1' }); edit(api, { travelConditions: 'B1' }); edit(api, { travelConditions: 'B2' });
  api.recordBookingUndo(api.readScheduleState().publishedSlots); api.recordAvailabilityUndo();
  const before = api.fixture.inspect(), view = api.readProfileState(coach), revision = api.readScheduleRevision();
  const savedStorage = stored.get(profileStorageKey);
  failures.add(profileStorageKey);
  const candidate = { ...plain(view.effective), bio: 'save A' };
  const failed = api.publishCoachProfileFields(coach, candidate, ['bio']);
  assert.equal(failed.ok, false); assert.equal(failed.reason, 'storage');
  assert.strictEqual(api.fixture.inspect(), before, 'Failure commits no saved/draft/history/tracking state');
  assert.strictEqual(api.readProfileState(coach), view); assert.equal(api.readScheduleRevision(), revision);
  assert.equal(stored.get(profileStorageKey), savedStorage);
  failures.delete(profileStorageKey);
  assert.equal(api.publishCoachProfileFields(coach, candidate, ['bio']).ok, true);
  assert.equal(api.readProfileState(coach).effective.travelConditions, 'B2');
  assert.equal(api.undoCoachProfileDraft(coach).ok, true);
  assert.equal(api.readProfileState(coach).effective.travelConditions, 'B1');
  assert.equal(api.readProfileState(coach).effective.bio, 'save A');
}
{
  const { api } = createOwnerApp(); seedUnknown(api);
  edit(api, { unknown: { unsent: [3, 4] } }); edit(api, { bio: 'A' });
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']).ok, true);
  assert.deepEqual(plain(api.readProfileState(coach).saved.unknown), { keep: [1, 2] });
  assert.deepEqual(plain(api.readProfileState(coach).draft.unknown), { unsent: [3, 4] });
  assert.equal(api.undoCoachProfileDraft(coach).ok, true);
  assert.deepEqual(plain(api.readProfileState(coach).effective.unknown), { keep: [1, 2] });
  assert.equal(api.readProfileState(coach).effective.bio, 'A'); assert.equal(api.readProfileState(coach).dirty, false);
}
{
  const { api } = createOwnerApp();
  edit(api, { bio: 'A1' }); edit(api, { bio: 'A2' });
  edit(api, { bio: 'Alex1' }, 'alex'); edit(api, { bio: 'Alex2' }, 'alex');
  const alex = api.readProfileState('alex'), alexHistory = history(api, 'coach-profile', 'alex');
  const otherSaved = api.readProfileState('sam');
  assert.equal(api.publishCoachProfileFields(coach, { ...plain(api.readProfileState(coach).saved), bio: 'Maya saved' }, ['bio']).ok, true);
  assert.strictEqual(api.readProfileState('alex'), alex, 'Another coach active draft/dirty/cache stays intact');
  assert.deepEqual(history(api, 'coach-profile', 'alex'), alexHistory);
  for (const row of alexHistory) assert(api.fixture.inspect().undoStack.includes(row));
  assert.strictEqual(api.readProfileState('sam'), otherSaved);
  assert.equal(api.undoCoachProfileDraft('alex').ok, true);
  assert.equal(api.readProfileState('alex').effective.bio, 'Alex1');
  assert.equal(api.readProfileState(coach).saved.bio, 'Maya saved');
}
{
  const { api } = createOwnerApp();
  edit(api, { bio: 'A1' }); edit(api, { bio: 'A2' });
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']).ok, true);
  assert.equal(api.readProfileState(coach).draft, null); assert.equal(api.readProfileState(coach).dirty, false);
  assert.equal(history(api).length, 0, 'Saving the only changed field leaves no fake undo');
  edit(api, { bio: 'B', travelConditions: 'both saved' });
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio', 'travelConditions']).ok, true);
  assert.equal(api.readProfileState(coach).draft, null); assert.equal(history(api).length, 0);
}
{
  const { api, calls } = createOwnerApp(); edit(api, { bio: 'A' });
  const candidate = plain(api.readProfileState(coach).effective);
  const before = api.fixture.inspect(), count = calls.length;
  for (const fields of [[], null, ['coachId'], ['id'], ['absent'], [''], [null]]) {
    assert.equal(api.publishCoachProfileFields(coach, candidate, fields).reason, 'fields');
    assert.strictEqual(api.fixture.inspect(), before);
  }
  assert.equal(api.publishCoachProfileFields('sam', candidate, ['bio']).reason, 'owner');
  assert.equal(calls.length, count);
  const other = api.readProfileState('alex').saved;
  api.recordBookingUndo(api.readScheduleState().publishedSlots);
  assert.equal(api.publishCoachProfileDraft(coach, { ...candidate, travelConditions: 'old full save' }).ok, true);
  assert.equal(api.readProfileState(coach).saved.travelConditions, 'old full save');
  assert.equal(api.readProfileState(coach).draft, null); assert.equal(history(api).length, 0);
  assert.equal(api.fixture.inspect().undoStack.length, 1); assert.strictEqual(api.readProfileState('alex').saved, other);
}
{
  const { api } = createOwnerApp();
  const base = plain(api.readProfileState(coach).saved);
  edit(api, { bio: 'A1' }); edit(api, { travelConditions: 'B1' });
  edit(api, { photoUrl: '/assets/new-photo.jpg' }); edit(api, { travelConditions: 'B2' });
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']).ok, true);
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['travelConditions']).ok, true);
  assert.equal(history(api).length, 1, 'Second section save retains exactly the unrelated photo transition');
  assert.equal(api.undoCoachProfileDraft(coach).ok, true);
  assert.equal(api.readProfileState(coach).effective.photoUrl, base.photoUrl);
  assert.equal(api.readProfileState(coach).effective.bio, 'A1');
  assert.equal(api.readProfileState(coach).effective.travelConditions, 'B2');
  assert.equal(api.readProfileState(coach).dirty, false);
}
{
  const { api } = createOwnerApp();
  api.fixture.configureHistoryLimit(4);
  edit(api, { bio: 'A' });
  for (let step = 1; step <= 8; step++) edit(api, { travelConditions: `B${step}` });
  assert.equal(history(api).length, 4);
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']).ok, true);
  for (const expected of ['B7', 'B6', 'B5', 'B4']) {
    assert.equal(api.undoCoachProfileDraft(coach).ok, true);
    assert.equal(api.readProfileState(coach).effective.travelConditions, expected);
    assert.equal(api.readProfileState(coach).effective.bio, 'A');
  }
  assert.equal(api.undoCoachProfileDraft(coach).reason, 'empty');
  assert.equal(api.readProfileState(coach).dirty, true, 'Trimmed history is not invented into a fake full rollback');
}
{
  const { api } = createOwnerApp();
  api.addAvailabilityBlocks([{ id: 'rest', coachId: coach, date: '2035-01-08', start: '12:00', end: '13:00', reason: 'preserve redo' }]);
  assert.equal(api.undoAvailabilityDraft().ok, true);
  assert.equal(api.readAvailabilityHistory().canRedo, true);
  const schedule = api.readScheduleState();
  edit(api, { bio: 'saved profile' });
  assert.equal(api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']).ok, true);
  assert.equal(api.readAvailabilityHistory().canRedo, true, 'Profile publication does not touch availability redo');
  const afterProfile = api.readScheduleState();
  for (const key of Object.keys(schedule).filter(key => !['coachProfiles', 'revision'].includes(key))) {
    assert.strictEqual(afterProfile[key], schedule[key], `Profile save preserves schedule field ${key}`);
  }
  assert(afterProfile.revision > schedule.revision, 'The saved profile legitimately invalidates its shared read revision');
  assert.equal(api.redoAvailabilityDraft().ok, true);
  assert.equal(api.readScheduleState().blockedExceptions.find(row => row.id === 'rest').reason, 'preserve redo');
  assert.equal(api.readProfileState(coach).saved.bio, 'saved profile');
}
{
  // Test-only bootstrap: service port is connected before dynamic owner import,
  // following the actual source boundary. No production globals or fixture edits.
  const code = (await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { connectServiceSource } from './js/core/config.js';
    export async function serviceOwner() {
      let actor = {id:'actor-one',coachId:'maya',role:'coach',status:'active'};
      const data = {slots:[],blockedExceptions:[],bookingRequests:[],coachProfiles:{maya:{coachId:'maya',bio:'saved',unknown:{keep:true}}}};
      connectServiceSource({readContext:()=>({service:true,mode:'service',user:actor}),readSession:()=>({user:actor}),
        readBootstrap:()=>({service:true,user:actor,data,capabilities:{timeZone:'America/Phoenix'}}),readPublicCoachProfiles:()=>[]});
      const owner = await import('./js/core/state.js');
      return {owner, changeActor(){actor={...actor,id:'actor-two'};}};
    }
  ` }, bundle: true, write: false, format: 'iife', globalName: 'serviceTest' })).outputFiles[0].text;
  let writes = 0;
  const context = vm.createContext({console:{warn(){},error(){}},Date,URL,URLSearchParams,
    localStorage:{getItem(){return null;},setItem(){writes++;},removeItem(){writes++;}}});
  vm.runInContext(code, context);
  const { owner: api, changeActor } = await context.serviceTest.serviceOwner();
  edit(api, { bio: 'draft' });
  const before = api.fixture.inspect();
  const result = api.publishCoachProfileFields(coach, plain(api.readProfileState(coach).effective), ['bio']);
  assert.equal(result.ok, false); assert.equal(result.persistence.reason, 'remote-required');
  assert.strictEqual(api.fixture.inspect(), before); assert.equal(writes, 0, 'Local operation cannot fake server confirmation');
  changeActor();
  assert.equal(api.undoCoachProfileDraft(coach).reason, 'actor');
  assert.strictEqual(api.fixture.inspect(), before, 'Actor rejection neither restores nor pops history');
}
{
  const { api } = createOwnerApp(); edit(api, { bio: 'unsent biography' });
  const candidate = plain(api.readProfileState(coach).effective);
  candidate.lessonOptions[0].price = 199.25;
  assert.equal(api.publishCoachProfileFields(coach, candidate, ['lessonOptions']).ok, true);
  candidate.lessonOptions[0].price = 999;
  assert.equal(api.readProfileState(coach).saved.lessonOptions[0].price, 199.25);
  assert(Object.isFrozen(api.readProfileState(coach).saved.lessonOptions[0]));
  assert.equal(api.undoCoachProfileDraft(coach).ok, true);
  assert.equal(api.readProfileState(coach).effective.lessonOptions[0].price, 199.25);
  assert.equal(api.readProfileState(coach).dirty, false);
}
{
  const { api, calls } = createOwnerApp();
  edit(api, { bio: 'A draft' }); edit(api, { travelConditions: 'B draft' });
  api.recordBookingUndo(api.readScheduleState().publishedSlots);
  const before = api.fixture.inspect(), view = api.readProfileState(coach), count = calls.length;
  const candidate = plain(view.effective);
  const forbidden = ['id', 'coachId', 'name', 'email', 'registeredName', 'loginEmail', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)];
  for (const field of forbidden) {
    // Use actual own properties, including __proto__, so rejection cannot pass
    // merely because the candidate omitted the protected field.
    const input = Object.fromEntries([...Object.entries(candidate), [field, field === 'coachId' ? coach : 'must not publish']]);
    const result = api.publishCoachProfileFields(coach, input, [field]);
    assert.equal(result.ok, false); assert.equal(result.reason, 'fields', field);
    assert.strictEqual(api.fixture.inspect(), before, `${field}: saved/draft/all mixed history untouched`);
    assert.strictEqual(api.readProfileState(coach), view);
  }
  assert.equal(calls.length, count, 'Forbidden identities/prototype keys never attempt persistence');
  assert.equal(api.publishCoachProfileFields(coach, { ...candidate, name: 'unsent identity', email: 'unsent@example.com' }, ['bio']).ok, true);
  assert.equal(api.readProfileState(coach).saved.name, view.saved.name);
  assert.equal(api.readProfileState(coach).saved.email, view.saved.email);
}
console.log('Profile fields PASS: real multi-step A/B undo rebasing, dedup, mixed/other-coach isolation, atomic failure+retry, immutable input/output, unknowns, clean and legacy full-save. Local owner only; NO server/browser claim.');
