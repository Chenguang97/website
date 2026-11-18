import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from './fixtures/owner-build.mjs';
const coachId = 'real-coach', actorId = 'account-coach';
const profile = { coachId, name: 'Actual account', rate: 80, basePriceUnitMinutes: 30, servedRinks: ['Real rink'], lessonOptions: [{ id: 'lesson-real', name: 'Actual lesson', duration: 30, price: 80, metadata: { keep: 1 } }], bio: '', unknown: { local: 1, server: 1 } };
const planning = { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [], unknown: { retained: 1 } };
const slot = { id: 'open1', coachId, date: '2035-01-08', start: '09:00', end: '10:00', location: 'Real rink', availabilityLocation: 'Real rink', booked: false, unknown: 'supply' };
const data = { schemaVersion: 1, coachProfiles: { [coachId]: profile }, slots: [slot], scheduling: planning, blockedExceptions: [], bookingRequests: [], rinks: [{ id: 'real-rink', name: 'Real rink' }], freestyleSessions: [] };
const runtime = `import {connectServiceSource} from ${JSON.stringify(new URL("../js/core/config.js", import.meta.url).pathname)};
let actor = ${JSON.stringify({ id: actorId, role: 'coach', status: 'active', coachId })};
export const readServiceContext = () => ({ mode:'service',service:true,user:actor });
export const productClient = {readContext:readServiceContext,readSession:()=>({user:actor}),readBootstrap:()=>(${JSON.stringify({ revision: 1, data })}),readPublicCoachProfiles:()=>[]};
export const requireServiceProjection = () => productClient.readBootstrap().data;
connectServiceSource(productClient);
export const changeTestActor = id => { actor = {...actor,id}; };`;
const source = `import "./js/service/runtime.js"; export * from './js/core/state.js'; export {changeTestActor} from './js/service/runtime.js'; export * from './js/core/data-store.js';`;
const code = (await build({ stdin: { contents: source, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'testOwner', plugins: [{ name: 'explicit-confirmed-projection', setup(build) {
  build.onResolve({ filter: /(?:^|\/)service\/runtime\.js$/ }, () => ({ path: 'runtime', namespace: 'test' }));
  build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: runtime, loader: 'js', resolveDir: process.cwd() }));
} }] })).outputFiles[0].text;
const plain = value => JSON.parse(JSON.stringify(value));
function create() {
  let storageTouches = 0;
  const context = vm.createContext({ URL, URLSearchParams, console, Date, localStorage: { getItem() { storageTouches++; throw Error('No service storage reads'); }, setItem() { storageTouches++; throw Error('No service writes'); }, removeItem() { storageTouches++; throw Error(); } } });
  vm.runInContext(code, context); return { api: context.testOwner, touches: () => storageTouches };
}
{
  const { api, touches } = create();
  assert.equal(api.resetDemoApplicationData().resetApplied, false);
  assert.equal(touches(), 0); assert.deepEqual(plain(api.readScheduleState().slots), [slot]);
  assert.equal(api.readProfileState('missing').saved.unavailable, true); assert.deepEqual(plain(api.readProfileState('missing').saved.lessonOptions), []); assert.equal(api.fixture.availabilityLesson('missing'), null);
  assert.equal(api.persistProfiles({}).persisted, false); assert.equal(touches(), 0, 'sync service writes are guarded');
  const edited = { ...plain(profile), bio: 'submitted', unknown: { local: 2, server: 1 } };
  api.replaceCoachProfileDraft(coachId, edited); api.recordCoachProfileUndo();
  const token = api.captureServiceProfilePublication({ coachId, commandId: 'profile1' }).submission;
  const history = plain(api.captureCoachProfileUndo());
  assert.equal(api.confirmServiceProfilePublication(token, { ok: false }).reason, 'unconfirmed'); assert.deepEqual(plain(api.captureCoachProfileUndo()), history);
  const later = plain(api.readProfileState(coachId).effective); later.bio = 'typed while awaiting';
  api.recordCoachProfileUndo(); api.replaceCoachProfileDraft(coachId, later);
  const accepted = plain(data); accepted.coachProfiles[coachId] = { ...edited, unknown: { local: 2, server: 3 } };
  const receipt = { ok: true, actorId, commandId: 'profile1', ackRevision: 2, revision: 2, data: accepted };
  assert.equal(api.confirmServiceProfilePublication(token, receipt).ok, true);
  assert.equal(api.readProfileState(coachId).saved.bio, 'submitted'); assert.equal(api.readProfileState(coachId).effective.bio, 'typed while awaiting');
  assert.equal(api.readProfileState(coachId).effective.unknown.server, 3); assert.equal(api.readProfileState(coachId).dirty, true);
  assert.equal(api.undoCoachProfileDraft(coachId).ok, true); assert.equal(api.readProfileState(coachId).effective.bio, 'submitted'); assert.equal(api.readProfileState(coachId).dirty, false, 'post-submit undo restores accepted baseline');
  api.replaceCoachProfileDraft(coachId, { ...plain(api.readProfileState(coachId).saved), bio: 'after confirmed retry' });
  assert.equal(api.confirmServiceProfilePublication(token, receipt).alreadyConfirmed, true); assert.equal(api.readProfileState(coachId).effective.bio, 'after confirmed retry');
  const before = api.readScheduleState(); const beforeProfile = api.readProfileState(coachId);
  assert.equal(api.receiveServiceProjection({ actorId, revision: 1, data }).reason, 'stale'); assert.strictEqual(api.readScheduleState(), before); assert.strictEqual(api.readProfileState(coachId), beforeProfile);
  assert.equal(api.receiveServiceProjection({ actorId: 'other', revision: 3, data }).reason, 'actor');
  assert.equal(api.confirmServiceProfilePublication({ ...token }, receipt).reason, 'unconfirmed');
  const remote = plain(accepted); remote.coachProfiles[coachId].unknown.server = 5;
  assert.equal(api.receiveServiceProjection({ actorId, revision: 3, data: remote }).ok, true); assert.equal(api.readProfileState(coachId).effective.bio, 'after confirmed retry'); assert.equal(api.readProfileState(coachId).effective.unknown.server, 5);
  api.changeTestActor('other'); assert.equal(api.receiveServiceProjection({ actorId, revision: 4, data: remote }).reason, 'actor'); assert.equal(touches(), 0);
}
{
  const { api } = create();
  const scope = { mode: 'dates', start: '2035-01-08', end: '2035-01-08' };
  const added = { date: slot.date, start: '11:00', end: '12:00', location: 'Real rink' };
  api.applyOpenAvailabilityPlan(coachId, { removed: [], added: [added] }, scope);
  const submitted = api.readScheduleState();
  const token = api.captureServiceAvailabilityPublication({ coachId, commandId: 'availability1' }).submission;
  api.applyOpenAvailabilityPlan(coachId, { removed: [], added: [{ ...added, start: '13:00', end: '14:00' }] }, scope);
  const confirmed = plain(data); confirmed.slots = plain(submitted.slots); confirmed.scheduling = plain(submitted.scheduling);
  const booked = { ...slot, id: 'booking-new', start: '09:00', end: '09:30', booked: true, status: 'Booked', lessonPrice: 77.77, student: { name: 'Server party' }, unknown: { booked: true } };
  confirmed.slots = confirmed.slots.filter(item => item.id !== 'open1'); confirmed.slots.push(booked);
  assert.equal(api.confirmServiceAvailabilityPublication(token, { ok: true, commandId: 'availability1', actorId, ackRevision: 2, revision: 2, data: confirmed }).ok, true);
  assert(api.readScheduleState().slots.some(item => item.start === '13:00' && !item.booked)); assert(api.readAvailabilityChanges().dirty);
  assert.equal(api.readScheduleState().publishedSlots.some(item => item.start === '13:00' && !item.booked), false);
  assert.deepEqual(plain(api.readScheduleState().slots.find(item => item.id === booked.id)), booked);
  assert.equal(api.undoAvailabilityDraft().ok, true);
  assert.equal(api.readScheduleState().slots.some(item => item.start === '13:00' && !item.booked), false);
  assert(api.readScheduleState().slots.some(item => item.start === '11:00' && !item.booked), 'undo cannot remove already confirmed publication');
  assert.deepEqual(plain(api.readScheduleState().slots.find(item => item.id === booked.id)), booked);
  assert.equal(api.readAvailabilityChanges().dirty, false);
}
{
  const { api } = create();
  api.replaceCoachProfileDraft(coachId, { ...profile, bio: 'one' });
  const token = api.captureServiceProfilePublication({ coachId, commandId: 'same-json-later-edit' }).submission;
  api.replaceCoachProfileDraft(coachId, api.readProfileState(coachId).effective); // native invalid input records edit without changing JSON
  const confirmed = plain(data); confirmed.coachProfiles[coachId].bio = 'one';
  assert.equal(api.confirmServiceProfilePublication(token, { ok: true, actorId, commandId: 'same-json-later-edit', ackRevision: 2, revision: 2, data: confirmed }).ok, true);
  assert.equal(api.readProfileState(coachId).dirty, true, 'ack must not silently discard later invalid/raw input editing intent');
}
console.log('Product client owner PASS (explicit synthetic projection, no HTTP): actor/revision guard, unknown fields, service missing-profile no demo, failed receipt isolation, pending profile/availability edits and undo rebase, idempotent ack, real booking snapshots, no browser storage.');

{
  const {api}=create();
  const config={...api.getSchedulingConfig(coachId),onlinePreparationMinutes:10};api.setSchedulingConfig(coachId,config);
  const token=api.captureServiceAvailabilityPublication({coachId,commandId:'only-open',candidate:{coachId,openSlots:[{id:slot.id,date:slot.date,start:slot.start,end:slot.end,location:slot.location}]}}).submission;
  const receipt={ok:true,commandId:'only-open',actorId,ackRevision:2,revision:2,data};
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt).ok,true);
  assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,10,'omitted config is NOT acknowledged');assert.equal(api.readAvailabilityChanges().dirty,true);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,0);assert.equal(api.readAvailabilityChanges().dirty,false);
}

{
 const {api}=create();const updated=plain(data);updated.availability=[{date:'2035-01-08',start:'11:00',hasOpenSlot:true}];
 assert.equal(api.receiveServiceProjection({actorId,revision:1,sequence:1,data:updated}).ok,true,'newer same-DB-revision rolling projection may be accepted');
 assert.equal(api.readConfirmedServiceProjection().sequence,1);
 const held=api.readScheduleState();assert.equal(api.receiveServiceProjection({actorId,revision:1,sequence:0,data}).reason,'revision');assert.strictEqual(api.readScheduleState(),held);
}
