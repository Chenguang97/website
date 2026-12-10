import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openProductStore } from '../server/product/store.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { dayOf } from '../js/domain/calendar-date.mjs';
import { resolveWeeklySupply } from '../js/domain/weekly-supply.mjs';
import { setup, users, now, date } from './product-domain-support/fixture.mjs';

// Real command transaction/projection + SQLite reopen; no HTTP transport claim.
const directory = await mkdtemp(path.join(tmpdir(), 'seven-server-scope-'));
const databasePath = path.join(directory, 'owned.sqlite');
let store, service, serial = 0, checks = 0;
const start = () => { store = openProductStore({ databasePath }); service = createDomainService({ store }); };
const snapshot = () => ({ workspace: store.readWorkspace(), audit: store.listAudit() });
const command = (payload, actor = 'c1', extra = {}) => ({ actor, body: { id: `mixed-${++serial}`, type: 'publish-availability', expectedRevision: store.readWorkspace().revision, payload: { openSlots: [], ...payload }, ...extra } });
const run = ({ actor, body }) => service.execute(store.findUserById(actor), body, now);
function reject(input, code) { const before = snapshot(); assert.throws(() => run(input), error => error.code === code); assert.deepEqual(snapshot(), before); checks++; }
const weekly = { mode: 'weekly', start: date, end: null };
const dates = { mode: 'dates', start: date, end: date };
const template = { id: 'weekly-rule', coachId: 'coach1', effectiveFrom: date, effectiveUntil: null, workWeek: [{ weekday: dayOf(date), start: '09:00', end: '12:00', location: 'A' }], unknown: { keep: 73 } };
const exception = { id: 'one-date', coachId: 'coach1', date, kind: 'rest', start: '10:00', end: '11:00', source: 'manual', unknown: { keep: true } };
try {
  start();
  const passwordHash = await hashPassword('SyntheticSevenScope2026!');
  for (const user of users) store.createUser({ ...user, passwordHash });
  const booking = { id: 'established', coachId: 'coach1', date: '2035-01-10', start: '15:00', end: '15:30', location: 'Zoom', availabilityLocation: 'Zoom', booked: true, status: 'Booked', lessonPrice: 73, studentUserId: 's1', unknown: { original: true } };
  const seed = setup({ slots: [booking] }).store.readWorkspace().data;
  store.transaction(() => store.writeWorkspace({ expectedRevision: 0, data: seed }));
  // Unsaved weekly lifetime selection followed by dates mode must publish one
  // mixed draft, even when editor bounds differ from the actual weekly rule.
  const remembered = { ...weekly, end: '2035-02-05' };
  const initial = command({ editingScope: dates, weeklyEditingScope: remembered, planning: { templates: [template], dateOverrides: [exception] } });
  const receipt = run(initial);
  assert.deepEqual(receipt.data.scheduling.weeklyEditingScopes.coach1, remembered);
  assert.deepEqual(store.readWorkspace().data.scheduling.templates, [template]);
  assert.deepEqual(store.readWorkspace().data.scheduling.dateOverrides, [exception]);
  assert.deepEqual(store.readWorkspace().data.slots, [booking]); checks++;
  const before = store.readWorkspace().data;
  run(command({ editingScope: remembered, weeklyEditingScope: remembered }));
  const after = store.readWorkspace().data;
  assert.deepEqual(after.slots, before.slots);
  assert.deepEqual(after.scheduling.templates, before.scheduling.templates);
  assert.deepEqual(after.scheduling.dateOverrides, before.scheduling.dateOverrides); checks++;
  const resolve = day => resolveWeeklySupply([], after.scheduling, [], 'coach1', day, day).map(({ start, end, location }) => ({ start, end, location }));
  assert.deepEqual(resolve(date), [{ start: '09:00', end: '10:00', location: 'A' }, { start: '11:00', end: '12:00', location: 'A' }]);
  assert.deepEqual(resolve('2035-01-15'), [{ start: '09:00', end: '12:00', location: 'A' }]); checks++;
  store.close(); start();
  assert.deepEqual(service.bootstrap(store.findUserById('c1'), now).data.scheduling.weeklyEditingScopes.coach1, remembered);
  assert.deepEqual(store.readWorkspace().data.scheduling.templates, [template]);
  assert.deepEqual(store.readWorkspace().data.scheduling.dateOverrides, [exception]); checks++;
  for (const actor of ['s1', 'c2']) assert(!Object.hasOwn(service.bootstrap(store.findUserById(actor), now).data.scheduling.weeklyEditingScopes || {}, 'coach1'));
  assert(!Object.hasOwn(service.bootstrap(null, now).data.scheduling, 'weeklyEditingScopes')); checks++;
  for (const memory of [{ ...dates }, { ...weekly, start: '2035-02-30' }, { ...weekly, end: '2035-01-01' }, { ...weekly, coachId: 'coach2' }]) reject(command({ editingScope: dates, weeklyEditingScope: memory }), memory.coachId ? 'invalid-field' : 'invalid-scope');
  reject(command({ editingScope: weekly, weeklyEditingScope: remembered }), 'invalid-scope');
  reject(command({ weeklyEditingScope: remembered }), 'invalid-scope');
  reject(command({ editingScope: dates, weeklyEditingScopes: { coach2: weekly } }), 'invalid-field');
  reject(command({ coachId: 'coach1', editingScope: dates, weeklyEditingScope: weekly }, 'c2'), 'forbidden');
  reject(command({ editingScope: dates }, 's1'), 'forbidden');
  reject(command({ editingScope: dates }, 'c1', { expectedRevision: 0 }), 'revision-conflict');
  const stable = snapshot(); assert.deepEqual(run(initial), receipt); assert.deepEqual(snapshot(), stable); checks++;
  const retry = command({ editingScope: dates, weeklyEditingScope: weekly });
  const append = store.appendAudit; store.appendAudit = () => { throw Error('synthetic postwrite failure'); };
  try { assert.throws(() => run(retry), /synthetic postwrite failure/); } finally { store.appendAudit = append; }
  assert.deepEqual(snapshot(), stable); assert.equal(store.getReceipt('c1', retry.body.id), null);
  run(retry); assert.deepEqual(store.readWorkspace().data.scheduling.weeklyEditingScopes.coach1, weekly); checks++;
  run(command({})); assert.deepEqual(store.readWorkspace().data.scheduling.weeklyEditingScopes.coach1, weekly); checks++;
  // Dates-first content survives an actual weekly rule edit in the same publish.
  const changedTemplate = { ...template, workWeek: [{ ...template.workWeek[0], end: '13:00' }] };
  run(command({ editingScope: weekly, weeklyEditingScope: weekly, planning: { templates: [changedTemplate], dateOverrides: [exception] } }));
  assert.deepEqual(store.readWorkspace().data.scheduling.templates, [changedTemplate]);
  assert.deepEqual(store.readWorkspace().data.scheduling.dateOverrides, [exception]);
  assert.deepEqual(store.readWorkspace().data.slots, [booking]); checks++;
  for (const end of ['2035-03-01', null]) {
    const memory = { ...weekly, end };
    run(command({ editingScope: dates, weeklyEditingScope: memory }));
    store.close(); start();
    const restored = service.bootstrap(store.findUserById('c1'), now).data;
    assert.deepEqual(restored.scheduling.weeklyEditingScopes.coach1, memory);
    assert.deepEqual(restored.scheduling.templates, [changedTemplate]);
    assert.deepEqual(restored.scheduling.dateOverrides, [exception]);
    assert.deepEqual(restored.slots, [booking]); checks++;
  }
  console.log(`PASS ${checks} mixed scope checks: real SQLite/commands/reopen; no HTTP claim`);
} finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
