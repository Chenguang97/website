import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { openProductStore } from '../server/product/store.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-server-storage-'));
const databasePath = path.join(directory, 'owned.sqlite');
const prepare = DatabaseSync.prototype.prepare;
let preparations = 0, store;
DatabaseSync.prototype.prepare = function (...args) { preparations++; return prepare.apply(this, args); };
try {
  store = openProductStore({ databasePath });
  const first = store.createUser({ id: 'one', email: 'one@fixture.test', name: 'One', role: 'student', passwordHash: 'scrypt$synthetic-store-only' });
  const second = store.createUser({ id: 'two', email: 'two@fixture.test', name: 'Two', role: 'student', passwordHash: 'scrypt$synthetic-store-only' });
  store.transaction(() => {
    const snapshot = store.readWorkspace();
    snapshot.data.slots = [{ id: 'historical', location: 'R', booked: true, lessonPrice: 73, future: { keep: [1] } }];
    snapshot.data.scheduling.weeklyEditingScopes = { coach: { mode: 'weekly', start: '2035-01-08', end: null } };
    store.writeWorkspace({ expectedRevision: snapshot.revision, data: snapshot.data });
    store.setMetadata('warm', 'saved');
    store.putReceipt({ actorId: first.id, key: 'original', fingerprint: 'same', response: { ok: true, future: [1] } });
    store.appendAudit({ actorId: first.id, action: 'warm', details: { future: [1] } });
  });
  const read = index => {
    const id = index % 2 ? first.id : second.id;
    assert.equal(store.findUserById(id).id, id);
    assert.equal(store.findUserByEmail(`${id === first.id ? 'one' : 'two'}@fixture.test`).id, id);
    assert.equal(store.listUsers().length, 2);
    assert.equal(store.getMetadata('warm'), 'saved');
    assert.equal(store.readWorkspace().data.slots[0].lessonPrice, 73);
    assert.equal(store.getReceipt(first.id, 'original').response.ok, true);
  };
  read(0); read(1);
  const before = preparations, at = performance.now();
  for (let index = 0; index < 100; index++) read(index);
  const compiled = preparations - before;
  console.log(JSON.stringify({ measurement: '600 warm actual SQLite reads', statementCompilations: compiled, elapsedMs: +(performance.now() - at).toFixed(3) }));
  assert.equal(compiled, 0, 'Warm literal SQL should reuse per-connection statements, never results or parameter bindings');
  const detached = store.readWorkspace(); detached.data.slots[0].future.keep.push(2);
  assert.deepEqual(store.readWorkspace().data.slots[0].future.keep, [1]);
  const original = store.readWorkspace(), audit = store.listAudit();
  assert.throws(() => store.transaction(() => {
    store.writeWorkspace({ expectedRevision: original.revision, data: { ...original.data, changed: true } });
    store.putReceipt({ actorId: first.id, key: 'rolled-back', fingerprint: 'same', response: { ok: true } });
    store.appendAudit({ action: 'rolled-back' });
    throw Error('synthetic rollback');
  }), /synthetic rollback/);
  assert.deepEqual(store.readWorkspace(), original); assert.deepEqual(store.listAudit(), audit);
  assert.equal(store.getReceipt(first.id, 'rolled-back'), null);
  assert.throws(() => store.transaction(() => store.writeWorkspace({ expectedRevision: 0, data: original.data })), error => error.code === 'revision-conflict');
  store.updateUser(first.id, { name: 'Updated' });
  assert.equal(store.findUserById(first.id).name, 'Updated'); assert.equal(store.findUserById(second.id).name, 'Two');
  store.close();
  assert.throws(() => store.readWorkspace(), /not open/);
  store = openProductStore({ databasePath });
  assert.equal(store.findUserById(first.id).name, 'Updated');
  assert.deepEqual(store.readWorkspace().data.scheduling.weeklyEditingScopes, original.data.scheduling.weeklyEditingScopes);
  assert.equal(store.getReceipt(first.id, 'original').response.future[0], 1);
  // A warmed statement must observe another connection's commit, not retain a
  // read snapshot or share a statement lifetime with a peer connection.
  const peer = openProductStore({ databasePath });
  try {
    const stale = store.readWorkspace();
    peer.transaction(() => peer.writeWorkspace({ expectedRevision: stale.revision, data: { ...stale.data, peerCommit: true } }));
    assert.equal(store.readWorkspace().data.peerCommit, true);
    assert.throws(() => store.transaction(() => store.writeWorkspace({ expectedRevision: stale.revision, data: stale.data })), error => error.code === 'revision-conflict');
  } finally { peer.close(); }
  const latest = store.readWorkspace();
  store.transaction(() => store.writeWorkspace({ expectedRevision: latest.revision, data: { ...latest.data, afterPeerClosed: true } }));
  assert.equal(store.readWorkspace().data.afterPeerClosed, true);
  console.log('Cleanup server storage PASS: prepared statements belong to one connection; fresh bindings/results, rollback/CAS/receipt/audit, unknown fields, price73 and reopen preserved.');
} finally {
  DatabaseSync.prototype.prepare = prepare;
  store?.close(); fs.rmSync(directory, { recursive: true, force: true });
}
