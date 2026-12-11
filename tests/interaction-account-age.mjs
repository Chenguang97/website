import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAccountAgeCategory } from '../js/domain/account-age.mjs';
import { setup, now } from './product-domain-support/fixture.mjs';
import { openProductStore } from '../server/product/store.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
for (const [profile, value] of [[{}, ''], [{ participantKind: 'adult' }, 'adults'], [{ participantKind: 'minor' }, 'kids-teens'], [{ participantKind: 'minor', ageCategory: 'adults' }, 'adults'], [{ participantKind: 'adult', ageCategory: '' }, ''], [{ participantKind: 'adult', ageCategory: 'future-unknown' }, '']]) {
  const before = structuredClone(profile); assert.equal(readAccountAgeCategory(profile), value); assert.deepEqual(profile, before);
}
for (const participantKind of ['adult', 'minor', undefined]) {
  const previous = { version: 1, ...(participantKind ? { participantKind } : {}), guardian: { name: 'Saved guardian', phone: '555' }, contact: { name: 'Legacy display', preferredChannel: 'sms' }, notifications: { bookingReminder: true, unknown: 'keep' }, safetyNote: 'PRIVATE', unknown: { keep: [1] } };
  const b = setup({ studentProfiles: { s1: previous } }); b.command('s1', 'book', { slotId: 'open1', start: '09:00', lessonId: 'l30' });
  const slots = JSON.stringify(b.store.readWorkspace().data.slots), users = JSON.stringify(b.store.listUsers());
  const before = b.store.readWorkspace(); b.service.bootstrap(b.store.findUserById('s1'), now); assert.deepEqual(b.store.readWorkspace(), before, 'Compatibility read never writes.');
  let version = 1;
  const unrelated = b.command('s1', 'save-student-profile', { profileVersion: version++, patch: { safetyNote: 'PRIVATE' } });
  assert(!Object.hasOwn(unrelated.data.studentProfile, 'ageCategory'), 'An unrelated save does not silently migrate old categories.');
  for (const ageCategory of ['kids-teens', 'adults', '']) {
    const receipt = b.command('s1', 'save-student-profile', { profileVersion: version++, patch: { ageCategory } });
    assert.equal(receipt.data.studentProfile.ageCategory, ageCategory);
    assert.equal(receipt.data.studentProfile.participantKind, participantKind);
    for (const key of ['guardian', 'contact', 'notifications', 'safetyNote', 'unknown']) assert.deepEqual(receipt.data.studentProfile[key], previous[key]);
    assert.equal(JSON.stringify(b.store.readWorkspace().data.slots), slots); assert.equal(JSON.stringify(b.store.listUsers()), users);
  }
  for (const ageCategory of ['kids', 'teens', 'adult', 'minor', 12, { age: 18 }]) {
    const current = b.store.readWorkspace();
    assert.throws(() => b.command('s1', 'save-student-profile', { profileVersion: version, patch: { ageCategory } }), error => error.status === 422);
    assert.deepEqual(b.store.readWorkspace(), current);
  }
}
const future = setup({ studentProfiles: { s1: { version: 1, ageCategory: 'future-unknown' } } });
assert.equal(future.command('s1', 'save-student-profile', { profileVersion: 1, patch: { contact: { phone: '123' } } }).data.studentProfile.ageCategory, 'future-unknown', 'An untouched future value remains intact.');
const independent = setup();
assert(independent.command('s1', 'save-student-profile', { profileVersion: 0, patch: { ageCategory: 'kids-teens' } }).ok, 'A preference does not create a guardian/legal status requirement.');
const protectedLegacy = setup({ studentProfiles: { s1: { version: 1, participantKind: 'minor' } } });
assert.throws(() => protectedLegacy.command('s1', 'save-student-profile', { profileVersion: 1, patch: { ageCategory: 'adults' } }), error => error.status === 422, 'Age preference does not bypass existing guardian protection.');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interaction-age-')); let db;
try {
  const databasePath = path.join(directory, 'age.sqlite'); db = openProductStore({ databasePath });
  const user = db.createUser({ name: 'Registered', email: 'registered@test.local', role: 'student', passwordHash: await hashPassword('age-test-password') });
  let service = createDomainService({ store: db });
  for (const [index, ageCategory] of ['kids-teens', 'adults'].entries()) {
    const command = { id: `age-${index}`, expectedRevision: index, type: 'save-student-profile', payload: { profileVersion: index, patch: { ageCategory } } };
    const receipt = service.execute(user, command, now); assert(receipt.ok); db.close(); db = openProductStore({ databasePath }); service = createDomainService({ store: db });
    assert.equal(service.bootstrap(user, now).data.studentProfile.ageCategory, ageCategory);
    assert.equal(service.execute(user, command, now).revision, index + 1, 'Original command replays without a second write.');
  }
} finally { db?.close(); fs.rmSync(directory, { recursive: true, force: true }); }
console.log('Interaction account age PASS: exact two categories, pure legacy projection, independent legal status, guardian protection, no unknown/identity/booking changes, rejected values atomic and actual SQLite reopen/replay. NO TCP.');
