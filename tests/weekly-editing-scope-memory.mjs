import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { withAvailabilityEditingScope, readRememberedWeeklyScope } from '../js/domain/availability-scope.mjs';
import { reconcilePlanningDraft } from '../js/domain/schedule-draft.mjs';
import { setup, now } from './product-domain-support/fixture.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
const weekly = { mode: 'weekly', start: '2035-01-08', end: null };
const finite = { ...weekly, end: '2035-02-01' };
const dates = { mode: 'dates', start: '2035-03-01', end: '2035-03-03' };
const planning = () => ({ configs: {}, generatedConfigFingerprints: {}, templates: [], locks: [], blocks: [], dateOverrides: [], suggestions: [], unknown: { keep: true } });
const frozen = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
};

// The same transition is the server's dependency; no duplicated transition in
// this test's synthetic receipts. No schema migration or template is implied.
{
  const original = frozen({ ...planning(), weeklyEditingScopes: { other: finite }, editingScopes: { other: dates } });
  const before = JSON.stringify(original), choice = frozen({ ...weekly });
  const next = withAvailabilityEditingScope(original, 'owner', choice);
  assert.deepEqual(readRememberedWeeklyScope(next, 'owner'), weekly);
  assert.notStrictEqual(next.editingScopes.owner, choice);
  assert.notStrictEqual(next.weeklyEditingScopes.owner, choice);
  assert.strictEqual(next.templates, original.templates);
  assert.strictEqual(next.unknown, original.unknown);
  assert.strictEqual(next.weeklyEditingScopes.other, original.weeklyEditingScopes.other);
  const switched = withAvailabilityEditingScope(next, 'owner', dates);
  assert.deepEqual(readRememberedWeeklyScope(switched, 'owner'), weekly);
  assert.deepEqual(switched.editingScopes.owner, dates);
  assert.equal(JSON.stringify(original), before);
  const memory = readRememberedWeeklyScope(switched, 'owner'); memory.end = '2036-01-01';
  assert.equal(readRememberedWeeklyScope(switched, 'owner').end, null);
  const empty = withAvailabilityEditingScope(planning(), 'owner', dates);
  assert(!Object.hasOwn(empty, 'weeklyEditingScopes'), 'No empty memory map is invented');
  const older = withAvailabilityEditingScope({ ...next, weeklyEditingScopes: { owner: finite } }, 'owner', dates);
  assert.deepEqual(readRememberedWeeklyScope(older, 'owner'), weekly, 'Actual active weekly beats stale memory');
  for (const invalid of [null, {}, dates, { ...weekly, start: 'bad' }, { ...finite, end: '2034-01-01' }, { ...weekly, end: false }]) {
    assert.equal(readRememberedWeeklyScope({ weeklyEditingScopes: { owner: invalid } }, 'owner'), null);
  }
  assert.equal(readRememberedWeeklyScope({ weeklyEditingScopes: Object.create({ owner: weekly }) }, 'owner'), null);
  assert.throws(() => withAvailabilityEditingScope(original, 'owner', { ...dates, end: null }), TypeError);
  const old = { ...planning(), weeklyEditingScopes: { owner: weekly, other: weekly } };
  const draft = { ...old, weeklyEditingScopes: { ...old.weeklyEditingScopes, owner: finite } };
  const incoming = { ...old, weeklyEditingScopes: { ...old.weeklyEditingScopes, other: finite } };
  assert.deepEqual(reconcilePlanningDraft(draft, old, incoming).weeklyEditingScopes, { owner: finite, other: finite });
  assert(!Object.hasOwn(reconcilePlanningDraft(planning(), planning(), planning()), 'weeklyEditingScopes'));
}

const code = (await build({ stdin: { resolveDir: process.cwd(), contents: `
 import {connectServiceSource} from './js/core/config.js';
 export async function mount(packet) {
  if(packet)connectServiceSource({readContext:()=>({mode:'service',service:true,user:packet.user}),readSession:()=>({user:packet.user}),readBootstrap:()=>packet,readPublicCoachProfiles:()=>[]});
  return {...await import('./js/core/state.js'),...await import('./js/core/availability-operations.js')};
 }
` }, bundle: true, write: false, format: 'iife', globalName: 'memoryTest' })).outputFiles[0].text;
async function create(storage = {}, packet) {
  const dom = new JSDOM('', { url: 'https://scope-memory.test', runScripts: 'outside-only', beforeParse(w) {
    const D = w.Date;
    w.Date = class extends D { constructor(...args) { super(...(args.length ? args : ['2035-01-01T15:00:00Z'])); } };
    for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
  } });
  dom.window.eval(code);
  return { dom, api: await dom.window.memoryTest.mount(packet) };
}
for (const remembered of [weekly, finite]) {
  let { dom, api: a } = await create();
  try {
    const initial = { ...planning(), editingScopes: { other: dates }, weeklyEditingScopes: { other: finite } };
    a.receivePublishedSchedule({ slots: [], scheduling: initial, blockedExceptions: [] });
    a.fixture.installDraftSlots([]); a.fixture.installDraftPlanning(initial); a.fixture.clearHistory();
    assert(a.changeCoachAvailabilityScope('maya', remembered).ok);
    assert.equal(a.readScheduleState().slots.length, 0); assert.equal(a.readScheduleState().scheduling.templates.length, 0);
    assert(a.publishAvailabilityDraft().ok);
    assert(a.changeCoachAvailabilityScope('maya', dates).ok);
    assert.equal(a.fixture.inspect().undoStack.filter(row => row.type === 'availability').length, 1);
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'weekly')), { scope: remembered, origin: 'remembered' });
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'weekly', 'published')), { scope: remembered, origin: 'owner' });
    assert(a.undoAvailabilityDraft().ok); assert.equal(a.readCoachAvailabilityScope('maya').mode, 'weekly');
    assert(a.redoAvailabilityDraft().ok); assert.equal(a.readCoachAvailabilityScope('maya').mode, 'dates');
    const held = JSON.stringify(a.readScheduleState()), setItem = dom.window.Storage.prototype.setItem;
    dom.window.Storage.prototype.setItem = () => { throw Error('quota'); };
    assert(!a.publishAvailabilityDraft().ok); assert.equal(JSON.stringify(a.readScheduleState()), held);
    dom.window.Storage.prototype.setItem = setItem;
    assert(a.cancelAvailabilityDraft().ok); assert.equal(a.readCoachAvailabilityScope('maya').mode, 'weekly');
    assert(a.changeCoachAvailabilityScope('maya', dates).ok); assert(a.publishAvailabilityDraft().ok);
    const storage = { ...dom.window.localStorage }; dom.window.close();
    ({ dom, api: a } = await create(storage));
    let writes = 0;
    dom.window.Storage.prototype.setItem = () => { writes++; };
    const before = JSON.stringify([a.readScheduleState(), a.readAvailabilityChanges(), a.readAvailabilityHistory()]);
    const read = a.readCoachAvailabilityScopeForMode('maya', 'weekly');
    assert.deepEqual(plain(read), { scope: remembered, origin: 'remembered' });
    assert(Object.isFrozen(read) && Object.isFrozen(read.scope));
    assert.throws(() => { read.scope.end = '2099-01-01'; }, TypeError);
    assert.equal(JSON.stringify([a.readScheduleState(), a.readAvailabilityChanges(), a.readAvailabilityHistory()]), before);
    assert.equal(writes, 0); assert.equal(a.readScheduleState().slots.length, 0);
    assert.deepEqual(plain(a.readScheduleState().scheduling.weeklyEditingScopes.other), finite);
    assert.deepEqual(plain(a.readScheduleState().scheduling.unknown), { keep: true });
  } finally { dom.window.close(); }
}

// Explicit memory has priority over ambiguous eras; without valid memory the
// pre-existing ambiguity guard must remain intact, rather than guessing dates.
{
  const { dom, api: a } = await create();
  try {
    const eras = [
      { id: 'old', coachId: 'maya', effectiveFrom: '2035-01-01', effectiveUntil: '2035-02-01', workWeek: [] },
      { id: 'future', coachId: 'maya', effectiveFrom: '2036-01-01', effectiveUntil: null, workWeek: [] },
    ];
    const base = { ...planning(), templates: eras, editingScopes: { maya: dates }, weeklyEditingScopes: { maya: finite } };
    a.fixture.installDraftPlanning(base);
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'weekly')), { scope: finite, origin: 'remembered' });
    a.fixture.installDraftPlanning({ ...base, editingScopes: { maya: weekly } });
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'weekly')), { scope: weekly, origin: 'owner' });
    a.fixture.installDraftPlanning({ ...base, weeklyEditingScopes: { maya: { ...weekly, end: false } } });
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'weekly')), { scope: null, origin: 'ambiguous' });
    a.fixture.installDraftPlanning({ ...planning(), weeklyEditingScopes: { maya: weekly } });
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('maya', 'dates')), { scope: null, origin: 'none' });
  } finally { dom.window.close(); }
}

// Explicit synthetic projection dependency: the server worker independently
// wires this same shared transition into SQLite/authorization/DTO filtering.
for (const later of [false, true]) {
  const f = setup({ slots: [] });
  const packet = f.service.bootstrap(f.store.findUserById('c1'), now);
  packet.data.scheduling.editingScopes = { coach1: weekly };
  const { dom, api: a } = await create({}, packet);
  try {
    assert(a.changeCoachAvailabilityScope('coach1', dates).ok);
    const candidate = { coachId: 'coach1', editingScope: dates };
    const capture = a.captureServiceAvailabilityPublication({ coachId: 'coach1', commandId: 'memory', candidate }); assert(capture.ok);
    const before = a.readScheduleState();
    assert(!a.confirmServiceAvailabilityPublication(capture.submission, { ok: false }).ok);
    assert.strictEqual(a.readScheduleState(), before, 'Failed receipt leaves the draft/history untouched');
    if (later) assert(a.changeCoachAvailabilityScope('coach1', finite).ok);
    const data = { ...packet.data, scheduling: withAvailabilityEditingScope(packet.data.scheduling, 'coach1', dates) };
    const ack = a.confirmServiceAvailabilityPublication(capture.submission, { ok: true, actorId: 'c1', commandId: 'memory', ackRevision: packet.revision + 1, revision: packet.revision + 1, data });
    assert(ack.ok); assert.equal(ack.availabilityDirty, later);
    assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('coach1', 'weekly', 'published')), { scope: weekly, origin: 'remembered' });
    if (later) {
      assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('coach1', 'weekly')), { scope: finite, origin: 'owner' });
      assert(a.undoAvailabilityDraft().ok);
      assert.equal(a.readAvailabilityChanges().dirty, false, 'Undo does not revert the confirmed dates/memory');
      assert.deepEqual(plain(a.readCoachAvailabilityScopeForMode('coach1', 'weekly')), { scope: weekly, origin: 'remembered' });
    } else assert.equal(a.undoAvailabilityDraft().reason, 'empty');
    assert.equal(a.readScheduleState().slots.length, 0); assert.equal(a.readScheduleState().scheduling.templates.length, 0);
  } finally { dom.window.close(); }
}
console.log('Weekly editing scope memory PASS: shared pure transition/input isolation, strict no-empty/no-fake-supply, per-coach rebase, finite/null local persistence/reload, immutable zero-write reads, atomic undo/redo/cancel/quota retry, synthetic same-transition ACK/late edit protection. NO TCP; backend hookup is separate.');
