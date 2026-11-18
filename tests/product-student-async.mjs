import assert from 'node:assert/strict';
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) };
const { createStudentAvailability, offerRows } = await import('../js/student/service-data.js');
const { createStudentCommands } = await import('../js/student/remote-actions.js');
const defer = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const offer = (extra = {}) => ({ id: 'real-source', sourceSlotId: 'real-source', date: '2035-02-01', start: '09:05', end: '09:35', coachId: 'real-coach', lessonId: 'real-lesson', lessonName: 'Thirty', duration: 30, location: 'Zoom', price: 73, ...extra });
assert.equal(offerRows([offer(), offer({ lessonId: '45', duration: 45 }), offer({ start: '09:15' }), offer({ location: 'Ice' })]).length, 3);
let session = { user: { id: 's1' } }, packet = { actorId: 's1', revision: 1, sequence: 1, data: { availabilityWindow: { start: '2035-01-01', end: '2035-01-31' }, availability: [offer({ date: '2035-01-08' })] } };
const queries = [], client = { readSession: () => session, getAvailability(query) { const pending = defer(); queries.push({ query, ...pending }); return pending.promise; } };
const reader = createStudentAvailability({ client, readProjection: () => packet });
let renders = 0; const destroy = reader.mount(() => renders++);
assert.equal(reader.readView('2035-01-08', '2035-01-14').rows.length, 1);
assert.equal(queries.length, 0);
assert.equal(reader.readView('2035-02-01', '2035-02-07').loaded, false);
for (let i = 0; i < 5; i++) reader.readView('2035-02-01', '2035-02-07');
assert.equal(queries.length, 0, 'Repeated view reads never issue requests.');
void reader.loadWindow('2035-02-01', '2035-02-07'); void reader.loadWindow('2035-02-08', '2035-02-14');
queries[0].resolve({ ok: true, data: { revision: 1, slots: [offer()] } }); await Promise.resolve();
assert.equal(renders, 0, 'Old date request cannot render the current week.');
queries[1].resolve({ ok: true, data: { revision: 1, slots: [offer({ date: '2035-02-08' })] } }); await Promise.resolve();
assert.equal(renders, 1);
assert.equal(reader.readView('2035-02-08', '2035-02-14').rows[0].date, '2035-02-08');
void reader.loadWindow('2035-03-01', '2035-03-07'); destroy();
queries[2].resolve({ ok: true, data: { revision: 1, slots: [offer()] } }); await Promise.resolve(); assert.equal(renders, 1);
const cleanup = reader.mount(() => renders++);
void reader.loadWindow('2035-04-01', '2035-04-07'); session = { user: { id: 's2' } };
queries[3].resolve({ ok: true, data: { revision: 1, slots: [offer()] } }); await Promise.resolve(); assert.equal(renders, 1); cleanup();

session = { user: { id: 's1' } }; const actions = [], retries = [], first = defer(); let refreshed = 0, completed = 0, projected = 0;
const operation = Object.freeze({ actorId: 's1', command: Object.freeze({ id: 'retained-key', type: 'book', expectedRevision: 1, payload: { slotId: 'source' } }) });
const commands = createStudentCommands({ execute(type, payload) { actions.push({ type, payload }); return first.promise; }, retry(receipt) { retries.push(receipt.operation); return Promise.resolve({ ok: true, committed: true, applied: true, operation, data: { result: { undoToken: 'token1' } } }); }, refresh() { refreshed++; return Promise.resolve({ ok: true, applied: true }); }, readSession: () => session });
const unmount = commands.mount({ changed() {}, projected() { projected++; } });
const submitted = commands.run('book', { slotId: 'source' }, () => completed++);
await commands.run('book', { slotId: 'other' }); assert.equal(actions.length, 1);
first.resolve({ ok: false, status: 503, committed: 'unknown', operation }); await submitted;
await commands.refresh(); assert.equal(commands.read().last.operation.command.id, 'retained-key'); assert.equal(actions.length, 1);
await commands.retry(); assert.equal(retries[0], operation); assert.equal(completed, 1); assert.equal(commands.read().canUndo, true);
unmount();
let next = defer();
const conflicts = createStudentCommands({ execute: () => next.promise, retry: () => { throw Error('must not retry conflict'); }, refresh: () => Promise.resolve({ ok: true, applied: true }), readSession: () => session });
conflicts.mount({ changed() {}, projected() {} }); const failed = conflicts.run('modify-booking', {});
next.resolve({ ok: false, status: 409, committed: false, operation }); await failed;
assert(conflicts.read().blocked); await conflicts.refresh(); assert.equal(conflicts.read().blocked, false);
session = { user: { id: 'foreign' } }; assert(conflicts.read().blocked);
assert.equal((await conflicts.run('book', {})).ok, false);
assert.equal(refreshed, 1); assert.equal(projected, 2); // refresh + confirmed retry
console.log('Student async models PASS (injected transport): composite offer keys, bootstrap/window query, date/mount/actor guards, exactly-once mutation, unknown same-operation retry and conflict rebase.');

// Exact lifecycle ordering from parent review: same actor and identical session
// object do not grant an old mount permission to close/clear the new view.
for (const resolvesWhileDetached of [false, true]) {
  const session = { user: { id: 'same-actor' } }, response = defer();
  let oldDomCallbacks = 0, newProjections = 0, newViewInput = 'later edit';
  const retained = { actorId: 'same-actor', command: { id: 'original-key', expectedRevision: 4, type: 'book', payload: { slotId: 'source', note: 'submitted before destroy' } } };
  const model = createStudentCommands({ execute: () => response.promise, retry: () => { throw Error('No new request on remount'); }, refresh: async () => ({ ok: true, applied: true }), readSession: () => session });
  const destroy = model.mount({ changed() {}, projected() {} });
  const pending = model.run('book', retained.command.payload, () => { oldDomCallbacks++; newViewInput = ''; });
  destroy();
  const success = { ok: true, committed: true, applied: true, operation: retained, data: { result: { undoToken: 'surviving-undo' } } };
  if (resolvesWhileDetached) { response.resolve(success); await pending; assert.equal(model.read().last, success); }
  model.mount({ changed() {}, projected() { newProjections++; } });
  if (!resolvesWhileDetached) { response.resolve(success); await pending; }
  assert.equal(oldDomCallbacks, 0, 'Old mount callback must never run in a new mount.');
  assert.equal(newViewInput, 'later edit');
  assert.equal(newProjections, 1, 'Current mount may synchronize confirmed facts once.');
  assert.equal(model.read().confirmed.operation, retained, 'Confirmed receipt retains the original operation/key.');
  assert.equal(model.read().canUndo, true);
  assert.equal(model.read().busy, false);
}
{
  const session = { user: { id: 'student' } };
  const model = createStudentCommands({ execute: async () => ({}), retry: async () => ({}), refresh: async () => { throw Error('Unexpected lower-layer rejection'); }, readSession: () => session });
  model.mount({ changed() {}, projected() {} });
  const receipt = await model.refresh();
  assert.equal(receipt.ok, false); assert.equal(model.read().busy, false);
}
console.log('Student command mount-epoch regression PASS: both completion orderings preserve confirmed operation/key/undo, never call old DOM continuation, and refresh rejection releases busy.');
{
  const session = { user: { id: 's1' } }, pending = [];
  let packet = { actorId: 's1', revision: 5, sequence: 1, data: { availability: [], availabilityWindow: { start: '2035-01-01', end: '2035-01-31' } } };
  const reader = createStudentAvailability({ client: { readSession: () => session, getAvailability() { const promise = defer(); pending.push(promise); return promise.promise; } }, readProjection: () => packet });
  reader.mount(() => {});
  const first = reader.loadWindow('2035-02-01', '2035-02-07');
  pending[0].resolve({ ok: true, data: { revision: 5, slots: [offer()] } }); await first;
  assert(reader.readView('2035-02-01', '2035-02-07').loaded);
  packet = { ...packet, sequence: 2 };
  assert.equal(reader.readView('2035-02-01', '2035-02-07').loaded, false, 'Same-revision new complete sequence invalidates partial availability.');
  assert.equal(pending.length, 1, 'Invalidating a read does not trigger hidden transport.');
  const next = reader.loadWindow('2035-02-01', '2035-02-07');
  pending[1].resolve({ ok: true, data: { revision: 6, slots: [offer()] } }); await next;
  assert.equal(reader.readView('2035-02-01', '2035-02-07').loaded, false, 'A newer partial revision cannot silently advance the complete owner; require explicit refresh.');
  assert(reader.readView('2035-02-01', '2035-02-07').status.includes('刷新'));
}
console.log('Student pure view regression PASS: reads do not fetch; complete sequence changes invalidate partial views; unmatched revisions remain unloaded pending explicit sync.');
