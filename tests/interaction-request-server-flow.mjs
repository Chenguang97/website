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
import { setup, users, now, date } from './product-domain-support/fixture.mjs';
import { canAcceptBookingRequest, acceptBookingRequest } from '../js/domain/booking-requests.mjs';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'interaction-requests-'));
const databasePath = path.join(directory, 'owned.sqlite');
const dispatch = process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === 'dispatch';
let server, store, serial = 0;
const sessions = {}, results = [];
const proposal = (extra = {}) => ({ date, start: '11:00', end: '11:30', location: 'A', lessonId: 'l30', price: 73.25, ...extra });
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
    Object.assign(req, { method, url: route, headers, socket: { localPort: port, remoteAddress: '127.0.0.1' } }); req.on('error', reject);
    const responseHeaders = {};
    const res = { headersSent: false,
      setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [name, value] of Object.entries(values)) this.setHeader(name, value); },
      end(value = '') { let json; try { json = JSON.parse(String(value)); } catch {} resolve({ status: this.status, json, headers: responseHeaders }); } };
    server.emit('request', req, res);
  });
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: route, method, headers }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json, headers: res.headers }); });
    }); req.on('error', reject); req.end(payload);
  });
}
const body = (type, payload, extra = {}) => ({ id: `interaction-${++serial}`, type, expectedRevision: store.readWorkspace().revision, payload, ...extra });
const submit = (actor, command) => request('/api/commands', { actor, method: 'POST', body: command, key: command.id });
async function execute(actor, type, payload) {
  const command = body(type, payload), result = await submit(actor, command);
  assert.equal(result.status, 200, JSON.stringify(result.json)); assert.equal(result.json.ok, true);
  return { command, response: result.json };
}
const snapshot = () => ({ workspace: store.readWorkspace(), audit: store.listAudit() });
const facts = () => { const { slots, scheduling, blockedExceptions } = store.readWorkspace().data; return { slots, scheduling, blockedExceptions }; };
const thread = id => store.readWorkspace().data.bookingRequests.find(row => row.id === id);
async function bootstrap(actor) { const result = await request('/api/bootstrap', { actor }); assert.equal(result.status, 200); return result.json; }
async function reject(actor, type, payload, status, code, extra = {}) {
  const before = snapshot(), command = body(type, payload, extra), result = await submit(actor, command);
  assert.equal(result.status, status, JSON.stringify(result.json)); if (code) assert.equal(result.json.code, code);
  assert.deepEqual(snapshot(), before); if (actor) assert.equal(store.getReceipt(actor, command.id), null);
}
async function check(name, fn) { await fn(); results.push(name); }
function seed() {
  const current = store.readWorkspace(), data = setup().store.readWorkspace().data;
  store.transaction(() => store.writeWorkspace({ expectedRevision: current.revision, data }));
}
try {
  await start();
  const passwordHash = await hashPassword('SyntheticInteraction2026!');
  for (const user of users) {
    const account = store.createUser({ ...user, passwordHash });
    const token = randomBytes(32).toString('base64url');
    store.createSession({ tokenHash: createHash('sha256').update(token).digest('hex'), userId: account.id, passwordVersion: account.passwordVersion, createdAt: now.toISOString(), expiresAt: '2035-01-02T15:00:00Z' });
    sessions[user.id] = { cookie: `icecoach_session=${token}` };
    const session = await request('/api/auth/session', { actor: user.id }); assert.equal(session.status, 200); sessions[user.id].csrf = session.json.csrfToken;
  }
  for (const adjustment of [false, true]) for (const accepted of [false, true]) await check(`${adjustment ? 'booking-change' : 'special-booking'} both replies → ${accepted ? 'accept' : 'reject'} → SQLite reopen`, async () => {
    seed();
    const bookingId = adjustment ? (await execute('s1', 'book', { slotId: 'open1', lessonId: 'l30' })).response.result.bookingId : undefined;
    const before = facts();
    const creation = await execute('s1', 'create-request', { coachId: 'coach1', ...(bookingId ? { bookingId } : {}), proposal: proposal(), message: '<Reply & request>' });
    const id = creation.response.result.requestId;
    assert.equal(thread(id).type, adjustment ? 'booking-change' : 'special-booking');
    assert.deepEqual(facts(), before, 'Negotiation does not reserve supply or modify original booking');
    const replay = await submit('s1', creation.command); assert.deepEqual(replay.json, creation.response);
    assert.equal(store.readWorkspace().data.bookingRequests.length, 1);
    for (const actor of ['c2', 's2', 'a1']) await reject(actor, 'message-request', { requestId: id, message: 'foreign' }, 403, 'forbidden');
    await reject(undefined, 'message-request', { requestId: id, message: 'anonymous' }, 401);
    await execute('c1', 'message-request', { requestId: id, message: 'Coach ordinary reply' });
    await execute('s1', 'message-request', { requestId: id, message: 'Student follow-up' });
    // Last coach reply hands the conversation to student, not proposal consent.
    await execute('c1', 'message-request', { requestId: id, message: 'Coach ready to accept' });
    assert.equal(thread(id).waitingFor, 'student'); assert.deepEqual(thread(id).acceptedBy, ['student']);
    assert.deepEqual(facts(), before);
    for (const actor of ['s1', 'c1']) {
      const projected = (await bootstrap(actor)).data.bookingRequests.find(row => row.id === id);
      assert.equal(projected.events.filter(event => event.type === 'message').length, 4);
      assert.equal(projected.events[1].message, '<Reply & request>');
      assert(!Object.hasOwn(projected, 'originalBookingSignature'));
    }
    for (const actor of ['s2', 'c2', undefined]) assert.equal((await bootstrap(actor)).data.bookingRequests.length, 0);
    await reject('s1', 'accept-request', { requestId: id, proposalVersion: 1 }, 409, 'request-not-actionable');
    await reject('c1', 'accept-request', { requestId: id, proposalVersion: 0 }, 409, 'proposal-version');
    const beforeResponse = snapshot();
    const result = await execute('c1', accepted ? 'accept-request' : 'end-request', { requestId: id, ...(accepted ? { proposalVersion: 1 } : {}) });
    assert.equal(thread(id).status, accepted ? 'agreed' : 'ended');
    if (accepted) {
      const booking = store.readWorkspace().data.slots.find(row => row.specialRequestId === id);
      assert(booking); assert.equal(booking.lessonPrice, 73.25); assert.equal(booking.studentUserId, 's1');
      if (adjustment) { assert.equal(booking.id, bookingId); assert.equal(booking.start, '11:00'); }
      assert.equal(store.readWorkspace().data.slots.filter(row => row.specialRequestId === id).length, 1);
    } else assert.deepEqual(facts(), before, 'Rejecting leaves original booking and supply unchanged');
    assert(store.readWorkspace().revision > beforeResponse.workspace.revision);
    const settled = snapshot();
    assert.deepEqual((await submit('c1', result.command)).json, result.response); assert.deepEqual(snapshot(), settled);
    await reject('c1', 'accept-request', { requestId: id, proposalVersion: 1 }, 409, 'request-not-actionable');
    await reject('s1', 'message-request', { requestId: id, message: 'late' }, 409, 'request-not-actionable');
    await stop(); await start();
    for (const actor of ['s1', 'c1']) assert.equal((await bootstrap(actor)).data.bookingRequests.find(row => row.id === id).status, accepted ? 'agreed' : 'ended');
    assert.deepEqual(snapshot(), settled, 'Durability/read-only refresh preserves exact workspace/audit');
  });
  await check('counterproposal + student own reply can accept current version, no stale consent', async () => {
    seed();
    const id = (await execute('s1', 'create-request', { coachId: 'coach1', proposal: proposal() })).response.result.requestId;
    const before = facts();
    await execute('c1', 'propose-request', { requestId: id, proposal: { start: '12:00', end: '12:30', price: 88.75 } });
    await execute('s1', 'message-request', { requestId: id, message: 'Agreed on details' });
    assert.equal(thread(id).waitingFor, 'coach'); assert.deepEqual(thread(id).acceptedBy, ['coach']); assert.deepEqual(facts(), before);
    await reject('s1', 'accept-request', { requestId: id, proposalVersion: 1 }, 409, 'proposal-version');
    await reject('c1', 'accept-request', { requestId: id, proposalVersion: 2 }, 409, 'request-not-actionable');
    await execute('s1', 'accept-request', { requestId: id, proposalVersion: 2 });
    assert.equal(store.readWorkspace().data.slots.find(row => row.specialRequestId === id).lessonPrice, 88.75);
  });
  await check('real conflict + stale revision + failed write rollback + same-key explicit retry', async () => {
    seed();
    const id = (await execute('s1', 'create-request', { coachId: 'coach1', proposal: proposal({ start: '09:00', end: '09:30' }) })).response.result.requestId;
    await execute('s2', 'book', { slotId: 'open1', lessonId: 'l30' });
    await reject('c1', 'accept-request', { requestId: id, proposalVersion: 1 }, 409);
    assert.equal(thread(id).status, 'negotiating');
    await reject('c1', 'message-request', { requestId: id, message: 'stale' }, 409, 'revision-conflict', { expectedRevision: 0 });
    const command = body('message-request', { requestId: id, message: 'Durable retry' }), before = snapshot();
    const append = store.appendAudit; store.appendAudit = () => { throw Error('Synthetic postwrite audit failure'); };
    try { assert.equal((await submit('c1', command)).status, 500); } finally { store.appendAudit = append; }
    assert.deepEqual(snapshot(), before); assert.equal(store.getReceipt('c1', command.id), null);
    assert.equal((await submit('c1', command)).status, 200);
    const saved = snapshot(); assert.equal((await submit('c1', command)).status, 200); assert.deepEqual(snapshot(), saved);
    assert.equal(thread(id).events.filter(event => event.message === 'Durable retry').length, 1);
  });
  await check('legacy acceptance eligibility is safe without fabricating consent', async () => {
    const legacy = { status: 'negotiating', expiresAt: '2035-01-02T00:00:00Z', waitingFor: 'coach', proposal: { version: 1 }, events: [] };
    assert(canAcceptBookingRequest(legacy, 'coach', now)); assert(!canAcceptBookingRequest(legacy, 'student', now)); assert(!canAcceptBookingRequest(legacy, 'admin', now));
    assert.equal(acceptBookingRequest({ ...legacy, acceptedBy: ['coach'] }, 'coach', now).status, 'negotiating');
    assert(!canAcceptBookingRequest({ ...legacy, status: 'agreed' }, 'coach', now));
    assert(!canAcceptBookingRequest({ ...legacy, expiresAt: now.toISOString() }, 'coach', now));
  });
  console.log(`PASS ${results.length} request server groups; real SQLite + ${dispatch ? 'HTTP listener dispatch NO TCP' : 'loopback HTTP'}; two types/replies/accept/reject/reopen/privacy/CAS/replay/conflict/rollback.`);
} finally {
  await stop(); await fs.rm(directory, { recursive: true, force: true });
  if (process.env.INTERACTION_REQUEST_SERVER_REPORT) await fs.writeFile(process.env.INTERACTION_REQUEST_SERVER_REPORT, JSON.stringify({ transport: dispatch ? 'dispatch NO TCP' : 'loopback HTTP', results }, null, 2) + '\n');
}
