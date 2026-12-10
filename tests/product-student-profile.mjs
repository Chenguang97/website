import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, now } from './product-domain-support/fixture.mjs';
import { openProductStore } from '../server/product/store.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';

const { store, service, command } = setup({ studentProfiles: { s1: { version: 2, unknown: { preserve: [1] }, contact: { name: '<img onerror=1>', unknownPhoneFormat: 'keep' } } } });
const booking = command('s1', 'book', { slotId: 'open1', lessonId: 'l30' });
const bookings = JSON.stringify(store.readWorkspace().data.slots);
const first = command('s1', 'save-student-profile', { profileVersion: 2, patch: { contact: { name: '<img onerror=1>', phone: '555-1234', preferredChannel: 'sms' }, participantKind: 'minor', guardian: { name: 'Parent', phone: '555' }, safetyNote: 'PRIVATE-HEALTH', skating: { longTermNote: 'PRIVATE-LEARNING' }, notifications: { marketing: false } } }, { id: 'profile-save' });
assert.equal(first.data.studentProfile.version, 3);
assert.deepEqual(first.data.studentProfile.unknown, { preserve: [1] });
assert.equal(first.data.studentProfile.contact.unknownPhoneFormat, 'keep');
assert.equal(JSON.stringify(store.readWorkspace().data.slots), bookings, 'Account save cannot move, cancel or reprice a booking.');
assert.equal(store.findUserById('s1').email, 'one@test.local');
const replay = service.execute(store.findUserById('s1'), { id: 'profile-save', expectedRevision: first.revision - 1, type: 'save-student-profile', payload: { profileVersion: 2, patch: { contact: { name: '<img onerror=1>', phone: '555-1234', preferredChannel: 'sms' }, participantKind: 'minor', guardian: { name: 'Parent', phone: '555' }, safetyNote: 'PRIVATE-HEALTH', skating: { longTermNote: 'PRIVATE-LEARNING' }, notifications: { marketing: false } } } }, now);
assert.deepEqual(replay, first);
for (const actor of ['s2', 'c1', 'a1', null]) {
  const packet = service.bootstrap(actor ? store.findUserById(actor) : null, now);
  assert(!JSON.stringify(packet).includes('PRIVATE-HEALTH'));
  assert(!JSON.stringify(packet).includes('PRIVATE-LEARNING'));
  assert(!Object.hasOwn(packet.data, 'studentProfiles'));
}
assert(!JSON.stringify(store.inspect().audit).includes('PRIVATE-HEALTH'));
const snapshot = JSON.stringify(store.inspect());
for (const payload of [
  { profileVersion: 3, patch: { userId: 's2' } },
  { profileVersion: 3, patch: { contact: { email: 'spoof@example.test' } } },
  { profileVersion: 3, patch: { guardian: { phone: '' } } },
  { profileVersion: 3, patch: { notifications: { marketing: 'yes' } } },
  { profileVersion: 2, patch: { safetyNote: '' } },
]) assert.throws(() => command('s1', 'save-student-profile', payload));
assert.equal(JSON.stringify(store.inspect()), snapshot, 'Invalid/obsolete patch must rollback data, receipts and audit.');
assert.throws(() => command('c1', 'save-student-profile', { profileVersion: 0, patch: {} }), { status: 403 });
command('s1', 'save-student-profile', { profileVersion: 3, patch: { participantKind: '', safetyNote: null, preferences: { acceptOtherCoaches: null }, guardian: { name: '', phone: '' } } });
assert.equal(service.bootstrap(store.findUserById('s1'), now).data.studentProfile.safetyNote, '');
assert.equal(service.bootstrap(store.findUserById('s1'), now).data.studentProfile.preferences.acceptOtherCoaches, null);
assert.equal(store.readWorkspace().data.slots.find((slot) => slot.id === booking.result.bookingId).lessonPrice, 60);
// Actual SQLite persistence without TCP/listening; independent from mock transport UI tests.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'product-student-profile-'));
let db;
try {
  const databasePath = path.join(temp, 'student.sqlite');
  db = openProductStore({ databasePath });
  const user = db.createUser({ name: 'Student', email: 'student@test.local', role: 'student', passwordHash: await hashPassword('student-test-password') });
  let api = createDomainService({ store: db });
  const command = { id: 'persist-profile', expectedRevision: 0, type: 'save-student-profile', payload: { profileVersion: 0, patch: { contact: { phone: '123' }, participantKind: 'adult' } } };
  api.execute(user, command, now); db.close();
  db = openProductStore({ databasePath }); api = createDomainService({ store: db });
  assert.equal(api.bootstrap(user, now).data.studentProfile.contact.phone, '123');
  assert.equal(api.execute(user, command, now).revision, 1);
} finally { db?.close(); fs.rmSync(temp, { recursive: true, force: true }); }
console.log('Student private profile PASS: actual SQLite restart/replay; actor-only projection, patch/clear/version/unknown fields, rollback, private audit and booking preservation.');
