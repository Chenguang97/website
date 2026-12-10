import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { Readable } from 'node:stream';
import { createHash, randomBytes } from 'node:crypto';
import { createProductServer } from '../server/product/http.mjs';
import { createProductApi } from '../server/product/product-api.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { readRememberedWeeklyScope } from '../js/domain/availability-scope.mjs';

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'weekly-scope-memory-'));
const databasePath = path.join(temporary, 'owned.sqlite');
const now = new Date('2035-01-01T15:00:00Z');
const dispatch = process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === 'dispatch';
const dates = { mode: 'dates', start: '2035-04-01', end: '2035-04-07' };
const foreign = { mode: 'weekly', start: '2035-01-08', end: null };
let server, store, serial = 0;
const accounts = {}, sessions = {}, results = [];

async function start() {
  server = createProductServer({ databasePath, clock: () => new Date(now), businessHandler: createProductApi() });
  store = server.productStore;
  if (!dispatch) await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
}
async function stop() {
  if (server?.listening) { server.closeIdleConnections(); await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  else server?.closeProductStore();
  server = null;
}
function request(route, { actor, method = 'GET', body, key } = {}) {
  const port = server.address()?.port || 4174;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`,
    ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    ...(actor ? { cookie: sessions[actor].cookie } : {}),
    ...(actor && sessions[actor].csrf ? { 'x-csrf-token': sessions[actor].csrf } : {}),
    ...(key ? { 'idempotency-key': key } : {}) };
  if (dispatch) return new Promise((resolve, reject) => {
    const req = Readable.from(payload === undefined ? [] : [payload]);
    Object.assign(req, { method, url: route, headers, socket: { localPort: port, remoteAddress: '127.0.0.1' } });
    req.on('error', reject);
    const responseHeaders = {};
    const res = {
      headersSent: false,
      setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [name, value] of Object.entries(values)) this.setHeader(name, value); },
      end(value = '') { const text = String(value); let json; try { json = JSON.parse(text); } catch {} resolve({ status: this.status, json, headers: responseHeaders }); },
    };
    server.emit('request', req, res);
  });
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: route, method, headers }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json, headers: res.headers }); });
    });
    req.on('error', reject); req.end(payload);
  });
}
const snapshot = () => ({ workspace: store.readWorkspace(), audit: store.listAudit() });
function command(payload, extra = {}) {
  return { id: `scope-memory-${++serial}`, expectedRevision: store.readWorkspace().revision, type: 'publish-availability', payload: { openSlots: [], ...payload }, ...extra };
}
const submit = (actor, body) => request('/api/commands', { actor, method: 'POST', body, key: body.id });
async function publish(actor, payload = {}) {
  const body = command(payload), response = await submit(actor, body);
  assert.equal(response.status, 200, response.json?.message); assert.equal(response.json.ok, true);
  return { body, response: response.json };
}
async function bootstrap(actor) {
  const response = await request('/api/bootstrap', { actor }); assert.equal(response.status, 200); return response.json;
}
function noSupplyChanged(before) {
  const after = store.readWorkspace().data;
  assert.deepEqual(after.slots, before.slots, 'No supply or established booking facts may be created/changed');
  assert.deepEqual(after.scheduling.templates, before.scheduling.templates, 'Scope memory does not create a template');
  assert.deepEqual(after.scheduling.futurePlanning, before.scheduling.futurePlanning);
}
async function check(name, fn) { await fn(); results.push(name); }

try {
  await start();
  const passwordHash = await hashPassword('SyntheticScopeMemory2026!');
  for (const [id, role, status] of [['first', 'coach', 'active'], ['second', 'coach', 'active'], ['pending', 'coach', 'pending'], ['student', 'student', 'active'], ['admin', 'admin', 'active']]) {
    accounts[id] = store.createUser({ email: `${id}@fixture.test`, name: `Synthetic ${id}`, role, status, coachId: role === 'coach' ? id : null, passwordHash });
    const token = randomBytes(32).toString('base64url');
    store.createSession({ tokenHash: createHash('sha256').update(token).digest('hex'), userId: accounts[id].id, passwordVersion: accounts[id].passwordVersion, createdAt: now.toISOString(), expiresAt: '2035-01-02T15:00:00Z' });
    sessions[id] = { cookie: `icecoach_session=${token}` };
    const session = await request('/api/auth/session', { actor: id }); assert.equal(session.status, 200);
    sessions[id].csrf = session.json.csrfToken;
  }
  const seed = store.readWorkspace();
  for (const id of ['first', 'second']) seed.data.coachProfiles[id] = { name: id, rate: 60, basePriceUnitMinutes: 30, servedRinks: ['Synthetic rink'], lessonOptions: [{ id: 'L', name: 'Lesson', duration: 30, price: 60 }] };
  seed.data.scheduling.futurePlanning = { unknown: ['preserve', { value: 73 }] };
  store.transaction(() => store.writeWorkspace({ expectedRevision: seed.revision, data: seed.data }));
  await check('legacy omitted scope and dates-first do not create memory map', async () => {
    await publish('first');
    assert(!Object.hasOwn(store.readWorkspace().data.scheduling, 'weeklyEditingScopes'));
    await publish('first', { editingScope: dates });
    assert(!Object.hasOwn(store.readWorkspace().data.scheduling, 'weeklyEditingScopes'));
    assert(!Object.hasOwn((await bootstrap('first')).data.scheduling, 'weeklyEditingScopes'));
  });
  await publish('second', { editingScope: foreign });
  await publish('second', { editingScope: dates });
  for (const end of ['2035-03-01', null]) await check(`empty finite/long weekly→dates→SQLite reopen→weekly end=${end}`, async () => {
    const weekly = { mode: 'weekly', start: '2035-02-01', end };
    const before = store.readWorkspace().data;
    assert.deepEqual(before.slots, []); assert.deepEqual(before.scheduling.templates, []);
    const initial = await publish('first', { editingScope: weekly });
    assert.deepEqual(initial.response.data.scheduling.weeklyEditingScopes?.first, weekly);
    await publish('first', { editingScope: dates });
    noSupplyChanged(before);
    assert.deepEqual(store.readWorkspace().data.scheduling.weeklyEditingScopes.second, foreign);
    await stop(); await start();
    const restored = await bootstrap('first');
    assert.deepEqual(restored.data.scheduling.editingScopes.first, dates);
    assert.deepEqual(restored.data.scheduling.weeklyEditingScopes, { first: weekly });
    assert.deepEqual(readRememberedWeeklyScope(restored.data.scheduling, 'first'), weekly);
    const stable = snapshot();
    const replay = await submit('first', initial.body);
    assert.equal(replay.status, 200); assert.deepEqual(replay.json, initial.response);
    assert.deepEqual(snapshot(), stable, 'Old successful receipt replay does not reinstall old active mode or wipe memory');
    const changedReplay = await submit('first', { ...initial.body, payload: { ...initial.body.payload, editingScope: dates } });
    assert.equal(changedReplay.status, 409); assert.equal(changedReplay.json.code, 'idempotency-conflict'); assert.deepEqual(snapshot(), stable);
    await publish('first', { editingScope: readRememberedWeeklyScope(restored.data.scheduling, 'first') });
    await publish('first', { editingScope: dates });
    const memory = store.readWorkspace().data.scheduling.weeklyEditingScopes;
    await publish('first');
    assert.deepEqual(store.readWorkspace().data.scheduling.weeklyEditingScopes, memory, 'Older clients omitting editingScope retain all remembered metadata');
    noSupplyChanged(before);
  });
  await check('bootstrap isolation and admin existing permission', async () => {
    const saved = snapshot();
    const own = await bootstrap('first'), other = await bootstrap('second'), admin = await bootstrap('admin');
    assert.deepEqual(Object.keys(own.data.scheduling.weeklyEditingScopes), ['first']);
    assert.deepEqual(Object.keys(other.data.scheduling.weeklyEditingScopes), ['second']);
    assert.deepEqual(admin.data.scheduling.weeklyEditingScopes, store.readWorkspace().data.scheduling.weeklyEditingScopes);
    for (const actor of [undefined, 'student', 'pending']) assert(!Object.hasOwn((await bootstrap(actor)).data.scheduling, 'weeklyEditingScopes'));
    assert.deepEqual(snapshot(), saved, 'Readers do not write storage');
  });
  await check('legacy active weekly without memory is remembered on dates save', async () => {
    const before = store.readWorkspace();
    before.data.scheduling.editingScopes.first = { mode: 'weekly', start: '2035-05-01', end: null };
    delete before.data.scheduling.weeklyEditingScopes.first;
    store.transaction(() => store.writeWorkspace({ expectedRevision: before.revision, data: before.data }));
    await publish('first', { editingScope: dates });
    assert.deepEqual((await bootstrap('first')).data.scheduling.weeklyEditingScopes.first, { mode: 'weekly', start: '2035-05-01', end: null });
  });
  await check('invalid legacy memory never leaks as a valid coach preference', async () => {
    const saved = store.readWorkspace().data.scheduling.weeklyEditingScopes.first;
    for (const invalid of [{ mode: 'dates', start: dates.start, end: dates.end }, { mode: 'weekly', start: '2035-02-30', end: null }, { mode: 'weekly', start: dates.end, end: dates.start }]) {
      const current = store.readWorkspace(); current.data.scheduling.weeklyEditingScopes.first = invalid;
      store.transaction(() => store.writeWorkspace({ expectedRevision: current.revision, data: current.data }));
      const before = snapshot(); assert(!Object.hasOwn((await bootstrap('first')).data.scheduling, 'weeklyEditingScopes')); assert.deepEqual(snapshot(), before);
    }
    const current = store.readWorkspace(); current.data.scheduling.weeklyEditingScopes.first = saved;
    store.transaction(() => store.writeWorkspace({ expectedRevision: current.revision, data: current.data }));
  });
  await check('role/input/stale rejection cannot overwrite memory or create receipts', async () => {
    const cases = [
      [undefined, { editingScope: dates }, 401], ['student', { editingScope: dates }, 403], ['admin', { editingScope: dates }, 403], ['pending', { editingScope: dates }, 403],
      ['second', { coachId: 'first', editingScope: dates }, 403],
      ['first', { weeklyEditingScopes: { second: foreign } }, 422],
      ['first', { planning: { weeklyEditingScopes: { second: foreign } } }, 422],
      ['first', { editingScope: { ...dates, coachId: 'second' } }, 422],
      ['first', { editingScope: { mode: 'dates', start: dates.start, end: null } }, 422],
      ['first', { editingScope: { mode: 'weekly', start: dates.end, end: dates.start } }, 422],
    ];
    for (const [actor, payload, status] of cases) {
      const before = snapshot(), body = command(payload), response = await submit(actor, body);
      assert.equal(response.status, status, response.json?.message); assert.deepEqual(snapshot(), before);
      if (actor) assert.equal(store.getReceipt(accounts[actor].id, body.id), null);
    }
    const before = snapshot(), body = command({ editingScope: { mode: 'weekly', start: '2035-06-01', end: null } }, { expectedRevision: 0 });
    const stale = await submit('first', body); assert.equal(stale.status, 409); assert.equal(stale.json.code, 'revision-conflict'); assert.deepEqual(snapshot(), before);
  });
  await check('failure after transition and durable write rolls back memory/revision/receipt/audit; same-key retry works', async () => {
    const before = snapshot();
    const weekly = { mode: 'weekly', start: '2035-07-01', end: '2035-07-31' };
    const body = command({ editingScope: weekly });
    const append = store.appendAudit; store.appendAudit = () => { throw Error('synthetic audit failure'); };
    let failed; try { failed = await submit('first', body); } finally { store.appendAudit = append; }
    assert.equal(failed.status, 500); assert.deepEqual(snapshot(), before); assert.equal(store.getReceipt(accounts.first.id, body.id), null);
    const retried = await submit('first', body); assert.equal(retried.status, 200); assert.deepEqual(retried.json.data.scheduling.weeklyEditingScopes.first, weekly);
    noSupplyChanged(before.workspace.data);
  });
  await check('failed later validation and established booking facts stay atomic', async () => {
    const current = store.readWorkspace();
    const booking = { id: 'established', coachId: 'first', date: '2035-01-10', start: '09:00', end: '09:30', location: 'Zoom', availabilityLocation: 'Zoom', booked: true, status: 'Booked', lessonPrice: 73, student: { name: 'Synthetic attendee' }, unknown: { keep: [1, 2] } };
    current.data.slots = [booking];
    store.transaction(() => store.writeWorkspace({ expectedRevision: current.revision, data: current.data }));
    const before = snapshot();
    const rejected = await submit('first', command({ editingScope: foreign, blockedExceptions: [{ id: 'collision', date: booking.date, start: booking.start, end: booking.end }] }));
    assert.equal(rejected.status, 409); assert.deepEqual(snapshot(), before);
    await publish('first', { editingScope: dates });
    noSupplyChanged(before.workspace.data);
    assert.deepEqual(store.readWorkspace().data.slots, [booking]);
  });
  console.log(`Weekly scope memory PASS: ${results.length} groups, actual SQLite reopen/transactions and ${dispatch ? 'actual listener dispatch NO TCP' : 'loopback HTTP'}; empty finite/long recovery, legacy omission, private projection, spoof/CAS/replay, rollback/retry and established price73 preserved.`);
} finally {
  await stop();
  if (process.env.WEEKLY_SCOPE_MEMORY_REPORT) await fs.writeFile(process.env.WEEKLY_SCOPE_MEMORY_REPORT, JSON.stringify({ transport: dispatch ? 'dispatch NO TCP' : 'loopback HTTP', passedGroups: results }, null, 2) + '\n');
  await fs.rm(temporary, { recursive: true, force: true });
}
