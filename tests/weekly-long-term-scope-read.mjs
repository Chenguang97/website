import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './js/core/state.js';
    export { changeCoachAvailabilityScope } from './js/core/availability-operations.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'scopeReadTest',
})).outputFiles[0].text;
const plain = value => JSON.parse(JSON.stringify(value));
const dates = { mode: 'dates', start: '2035-02-01', end: '2035-02-07' };
const long = { mode: 'weekly', start: '2035-01-08', end: null };
const template = { id: 'real-week', coachId: 'maya', effectiveFrom: long.start, effectiveUntil: null,
  workWeek: [{ weekday: 0, start: '09:07', end: '12:13', location: 'Zoom' }], unknown: { keep: true } };
const planning = { configs: {}, templates: [template], dateOverrides: [], locks: [], blocks: [], suggestions: [],
  generatedConfigFingerprints: {}, editingScopes: { maya: dates }, unknown: { keep: true } };
function create(storage = {}) {
  const dom = new JSDOM('', { url: 'https://scope-read.test', runScripts: 'outside-only', beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2035-01-01T08:00:00'])); } };
    for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
  } });
  dom.window.eval(source);
  return dom;
}
let dom = create();
try {
  let a = dom.window.scopeReadTest;
  a.receivePublishedSchedule({ slots: [], scheduling: planning, blockedExceptions: [] });
  a.fixture.installDraftPlanning(planning);
  a.fixture.clearHistory();
  assert(a.publishAvailabilityDraft().ok);
  const persisted = { ...dom.window.localStorage };
  dom.window.close();
  dom = create(persisted);
  a = dom.window.scopeReadTest;
  const w = dom.window;
  let writes = 0;
  for (const method of ['setItem', 'removeItem', 'clear']) {
    const original = w.Storage.prototype[method];
    w.Storage.prototype[method] = function (...args) { writes++; return original.apply(this, args); };
  }
  const facts = () => JSON.stringify({
    schedule: a.readScheduleState(), changes: a.readAvailabilityChanges(),
    history: a.fixture.inspect().undoStack, historyFacts: a.readAvailabilityHistory(),
    storage: { ...w.localStorage },
  });
  const read = (mode, expected, origin, from = 'draft') => {
    const before = facts(), written = writes;
    const result = a.readCoachAvailabilityScopeForMode('maya', mode, from);
    assert.deepEqual(plain(result), { scope: expected, origin });
    assert(Object.isFrozen(result));
    if (result.scope) {
      assert(Object.isFrozen(result.scope));
      assert.throws(() => { result.scope.end = '2099-01-01'; }, TypeError);
    }
    assert.throws(() => { result.origin = 'owner'; }, TypeError);
    assert.equal(facts(), before, 'A read cannot change revision/draft/published/dirty/history/redo/storage');
    assert.equal(writes, written, 'A read cannot even perform an equal-value storage write');
    return result;
  };
  // Cross-reload: the owner is in dates mode while its real long weekly rule survives.
  assert.deepEqual(plain(a.readCoachAvailabilityScope('maya')), dates, 'Old API keeps returning current owner mode');
  read('dates', dates, 'owner');
  read('weekly', long, 'template');
  read('weekly', long, 'template', 'published');
  const input = { ...long, end: '2036-01-01' };
  assert(a.changeCoachAvailabilityScope('maya', input).ok);
  input.end = '2099-01-01';
  const finite = { ...long, end: '2036-01-01' };
  read('weekly', finite, 'owner');
  read('dates', null, 'none');
  read('weekly', long, 'template', 'published');
  read('dates', dates, 'owner', 'published');
  assert(a.undoAvailabilityDraft().ok);
  assert(a.readAvailabilityHistory().canRedo);
  read('weekly', long, 'template');
  read('dates', dates, 'owner');
  assert(a.readAvailabilityHistory().canRedo, 'Read-only mode restoration must preserve redo');
  assert(a.redoAvailabilityDraft().ok);
  read('weekly', finite, 'owner');

  function install(templates, editingScopes = { maya: dates }) {
    a.fixture.installDraftPlanning({ ...planning, templates, editingScopes });
  }
  const finiteTemplate = { ...template, effectiveUntil: '2035-03-01' };
  install([finiteTemplate]);
  read('weekly', { ...long, end: '2035-03-01' }, 'template');
  read('dates', dates, 'owner');
  // A stored matching owner wins even when templates have multiple eras.
  const future = { ...template, id: 'future-long', effectiveFrom: '2036-01-01' };
  install([finiteTemplate, future], { maya: finite });
  read('weekly', finite, 'owner');
  install([finiteTemplate, future]);
  read('weekly', null, 'ambiguous');
  assert.deepEqual(plain(a.readCoachAvailabilityScope('maya')), dates);
  install([finiteTemplate, future], {});
  read('weekly', null, 'ambiguous');
  read('dates', null, 'none');
  // Canonical empty weeks still carry a real rule lifetime (all days closed).
  install([{ ...finiteTemplate, workWeek: [] }]);
  read('weekly', { ...long, end: '2035-03-01' }, 'template');
  for (const until of [undefined, null, '']) {
    const row = { ...template };
    if (until === undefined) delete row.effectiveUntil;
    else row.effectiveUntil = until;
    install([row]);
    read('weekly', long, 'template');
  }
  const unusable = [
    { ...template, id: undefined }, { ...template, id: '' }, { ...template, id: '  ' },
    { id: 'legacy-config', coachId: 'maya', effectiveStart: long.start, days: [0], unknown: 1 },
    { ...template, id: 'not-a-week', workWeek: {} },
    { ...template, id: 'other-coach', coachId: 'other' },
    { ...template, id: 'invalid-start', effectiveFrom: '2035-02-30' },
    { ...template, id: 'reversed', effectiveUntil: '2034-01-01' },
    ...[false, 0, [], {}, 'nonsense'].map((effectiveUntil, i) => ({ ...template, id: `invalid-end-${i}`, effectiveUntil })),
  ];
  for (const rows of [[], unusable]) { install(rows); read('weekly', null, 'none'); }
  install(unusable, {});
  read('dates', null, 'none');
  // Reuse doesn't mutate caller fixtures, unknown template fields or old read semantics.
  const external = { ...template, unknown: { keep: true } };
  const inputBefore = JSON.stringify(external);
  install([external]);
  const detached = read('weekly', long, 'template');
  assert.equal(JSON.stringify(external), inputBefore);
  external.effectiveUntil = '2099-01-01'; external.unknown.keep = false;
  assert.equal(detached.scope.end, null);
  read('weekly', long, 'template');
  assert.equal(a.readScheduleState().scheduling.templates[0].unknown.keep, true);
  for (const mode of ['Weekly', '', null, 0, {}, 'infinite']) {
    const before = facts(), written = writes;
    assert.throws(() => a.readCoachAvailabilityScopeForMode('maya', mode), error => error.name === 'TypeError');
    assert.equal(facts(), before); assert.equal(writes, written);
  }
  for (const from of ['saved', '', null, true, {}]) {
    const before = facts(), written = writes;
    assert.throws(() => a.readCoachAvailabilityScopeForMode('maya', 'weekly', from), error => error.name === 'TypeError');
    assert.throws(() => a.readCoachAvailabilityScope('maya', from), error => error.name === 'TypeError');
    assert.equal(facts(), before); assert.equal(writes, written);
  }
  console.log('Scope-for-mode PASS: real persisted reload dates→weekly-long, owner precedence, finite/source isolation/undo+redo, multiple-era ambiguity, none/legacy/config/invalid inputs, immutable detached values and zero state/history/revision/storage writes. NO TCP.');
} finally { dom.window.close(); }
