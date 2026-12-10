import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openProductStore } from '../server/product/store.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { workspace } from '../server/product/business-values.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-server-workspace-'));
let store;
const stringify = JSON.stringify;
try {
  for (const input of [{}, { schemaVersion: 1, slots: [], scheduling: { editingScopes: { c: { mode: 'dates', start: '2035-01-08', end: '2035-01-09' } }, weeklyEditingScopes: { c: { mode: 'weekly', start: '2035-01-01', end: null } }, future: [1] }, unknown: { keep: true } }, { scheduling: { configs: null, blocks: null }, slots: null }]) {
    const unchanged = stringify(input);
    assert.deepEqual(workspace(workspace(input)), workspace(input), 'Compatibility normalization is idempotent for JSON workspace values');
    assert.equal(stringify(input), unchanged);
  }
  store = openProductStore({ databasePath: path.join(directory, 'owned.sqlite') });
  const admin = store.createUser({ id: 'admin', name: 'Admin', email: 'admin@fixture.test', role: 'admin', passwordHash: 'scrypt$synthetic-store-only' });
  const snapshot = store.readWorkspace();
  snapshot.data.cleanupSerializationCanary = 'whole-workspace';
  snapshot.data.slots = Array.from({ length: 500 }, (_, index) => ({ id: `past-${index}`, coachId: 'historical', date: '2030-01-01', start: '09:00', end: '09:30', location: 'R', booked: true, status: 'Booked', lessonPrice: 73, unknown: { keep: [index], photo: 'x'.repeat(300) } }));
  snapshot.data.rinks = [{ id: 'rink', name: 'R', active: true }];
  store.transaction(() => store.writeWorkspace({ expectedRevision: snapshot.revision, data: snapshot.data }));
  const service = createDomainService({ store });
  const command = { id: 'same-operation', expectedRevision: store.readWorkspace().revision, type: 'admin-update-rink', payload: { rink: { id: 'rink', name: 'R', address: 'Changed' } } };
  let serializations = 0, response;
  JSON.stringify = function (value, ...rest) {
    if (value?.cleanupSerializationCanary === 'whole-workspace') serializations++;
    return stringify(value, ...rest);
  };
  try { response = service.execute(admin, command, new Date('2035-01-01T15:00:00Z')); }
  finally { JSON.stringify = stringify; }
  console.log(JSON.stringify({ measurement: 'one real SQLite admin command', wholeWorkspaceSerializations: serializations }));
  assert.equal(serializations, 4, 'Candidate ownership, strict persistence and projection remain; redundant post-write normalization is absent');
  assert.equal(response.ok, true); assert.equal(response.data.slots.length, 500);
  assert.deepEqual(store.readWorkspace().data.slots, snapshot.data.slots.map(row => ({ ...row, availabilityLocation: row.location })));
  response.data.slots[0].unknown.keep.push('response edit');
  assert.deepEqual(store.readWorkspace().data.slots[0].unknown.keep, [0]);
  const replay = service.execute(admin, command, new Date('2035-01-01T15:00:00Z'));
  assert.deepEqual(replay.data.slots[0].unknown.keep, [0], 'Detached response cannot alter persisted idempotency receipt');
  const before = store.readWorkspace(), audit = store.listAudit(), append = store.appendAudit;
  store.appendAudit = () => { throw Error('synthetic audit failure'); };
  try { assert.throws(() => service.execute(admin, { ...command, id: 'failure', expectedRevision: before.revision }, new Date('2035-01-01T15:00:00Z')), /synthetic audit failure/); }
  finally { store.appendAudit = append; }
  assert.deepEqual(store.readWorkspace(), before); assert.deepEqual(store.listAudit(), audit); assert.equal(store.getReceipt(admin.id, 'failure'), null);
  console.log('Cleanup server workspace PASS: one projection normalization, JSON compatibility, durable canonical output, detached response/replay, real transaction rollback and historical price/metadata preserved.');
} finally {
  JSON.stringify = stringify; store?.close(); fs.rmSync(directory, { recursive: true, force: true });
}
