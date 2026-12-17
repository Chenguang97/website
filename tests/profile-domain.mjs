import assert from 'node:assert/strict';
import * as pricing from '../js/domain/pricing.mjs';
import { addCatalogLesson, editCatalogLesson, removeCatalogLesson, defaultLessonPrice, hasFutureLessonBookings, lessonDisplayName } from '../js/domain/lesson-catalog.mjs';
import { replaceProfileFields, prepareProfileSave, addProfileSpecialty, selectProfileSpecialty, removeProfileSpecialty } from '../js/domain/profile-editing.mjs';
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const catalog = freeze([
  { id: 'lesson-123', name: 'Historical name', duration: 30, price: 99.99, enabled: true, future: { metadata: ['keep'] } },
  { id: 'other', name: 'Other', duration: 60, price: 200 },
]);
const bookings = freeze([{ id: 'reserved', coachId: 'maya', booked: true, status: 'Booked', date: '2035-01-01', lessonName: 'Historical name', lessonDuration: '30', lessonPrice: 88.88, future: { keep: true } }]);
const before = JSON.stringify({ catalog, bookings });
const clock = { now: () => 123, today: '2035-01-01' };
assert.equal(defaultLessonPrice(101, 45, pricing), '151', 'default keeps floor pricing');
assert.equal(defaultLessonPrice('', 45, pricing), '');
assert.equal(defaultLessonPrice(100, '', pricing), '');
for (const price of ['0', '0.01', '12.34']) assert.equal(addCatalogLesson(catalog, { name: '', duration: '45', price }, clock, pricing).ok, true);
for (const price of ['', '12.345', '-1', 'Infinity']) assert.equal(addCatalogLesson(catalog, { name: '', duration: '45', price }, clock, pricing).ok, false);
assert.equal(addCatalogLesson(catalog, { name: '', duration: '', price: '1' }, clock, pricing).ok, false);
const added = addCatalogLesson(catalog, { name: '', duration: '45', price: '121.23' }, clock, pricing);
assert.equal(added.catalog[2].id, 'lesson-123-1');
assert.equal(addCatalogLesson(added.catalog, { name: 'Again', duration: 30, price: '1' }, clock, pricing).catalog[3].id, 'lesson-123-2');
assert.equal(added.catalog[2].name, '45 分钟私教');
const edited = editCatalogLesson(catalog, 'lesson-123', { name: 'Repriced', duration: '45', price: '123.45' });
assert.equal(edited.catalog[0].price, 123.45); assert.deepEqual(edited.catalog[0].future, catalog[0].future);
assert.notEqual(edited.catalog[0].future, catalog[0].future);
assert.equal(editCatalogLesson(catalog, 'lesson-123', { name: '', duration: '45', price: '' }).catalog[0].name, '30 分钟私教', 'retain inline fallback');
assert.equal(editCatalogLesson(catalog, 'lesson-123', { name: '', duration: '45', price: '' }, { saving: true }).catalog[0].name, '45 分钟私教');
assert.equal(removeCatalogLesson(catalog, 'lesson-123', bookings, 'maya', clock).reason, 'future-booking');
assert.equal(removeCatalogLesson(catalog, 'other', bookings, 'maya', clock).ok, true);
// Legacy correctness findings are deliberately characterized (see CORRECTNESS.md).
assert.equal(removeCatalogLesson(edited.catalog, 'lesson-123', bookings, 'maya', clock).ok, true, 'legacy guard matches historical name/duration, not stable identity');
assert.equal(editCatalogLesson(catalog, 'lesson-123', { name: 'Historical name', duration: '', price: '' }).catalog[0].price, 99.99);
assert.equal(editCatalogLesson(catalog, 'lesson-123', { name: 'Historical name', duration: '', price: '0' }).catalog[0].price, 0);
for (const duration of ['-15', '-30', '0', '7', '20', '1000', '1455', '30.5', 'abc', ' ']) assert.equal(addCatalogLesson(catalog, { name: 'Bad duration', duration, price: '1' }, clock, pricing).ok, false, `duration ${duration} rejected`);
for (const duration of ['15', '45', '1440']) assert.equal(addCatalogLesson(catalog, { name: 'Good duration', duration, price: '1' }, clock, pricing).ok, true, `duration ${duration} accepted`);
// Save checkpoint keeps typed values so validation sees them (no silent fallback).
const typed = editCatalogLesson(catalog, 'lesson-123', { name: 'Historical name', duration: '-30', price: '' }, { saving: true }).catalog;
assert.equal(typed[0].duration, -30); assert.equal(typed[0].price, '');
const badSave = prepareProfileSave({ lessonOptions: catalog }, { rate: '100', lessonOptions: typed, servedRinks: ['A'], travelConditions: '' }, pricing);
assert.equal(badSave.ok, false); assert.equal(badSave.field, 'duration'); assert.match(badSave.message, /15 的倍数/);
const blankPrice = prepareProfileSave({ lessonOptions: catalog }, { rate: '100', lessonOptions: [{ ...catalog[0], price: '' }], servedRinks: ['A'], travelConditions: '' }, pricing);
assert.equal(blankPrice.ok, false); assert.equal(blankPrice.field, 'price'); assert.match(blankPrice.message, /请填写/);
// Display names: legacy English defaults read as Chinese everywhere.
assert.equal(lessonDisplayName('30 min private lesson'), '30 分钟私教');
assert.equal(lessonDisplayName('45-minute private lesson'), '45 分钟私教');
assert.equal(lessonDisplayName('Edges'), 'Edges'); assert.equal(lessonDisplayName(''), '私教课');
// Renaming (e.g. saving the translated name) keeps future-booking protection.
const translated = [{ ...catalog[0], name: '30 分钟私教' }, catalog[1]];
assert.equal(removeCatalogLesson(translated, 'lesson-123', [{ ...bookings[0], lessonName: '30 min private lesson' }], 'maya', clock).reason, 'future-booking');
assert.equal(removeCatalogLesson([{ ...catalog[0], name: 'Renamed' }, catalog[1]], 'lesson-123', [{ ...bookings[0], lessonId: 'lesson-123' }], 'maya', clock).reason, 'future-booking');

assert.equal(removeCatalogLesson([catalog[0]], 'lesson-123', [], 'maya', clock).reason, 'last-lesson');
for (const extra of [{ status: 'CANCELLED' }, { date: '2034-12-31' }, { coachId: 'someone-else' }, { booked: false }, { lessonName: 'Different' }]) {
  assert.equal(hasFutureLessonBookings(catalog[0], [{ ...bookings[0], ...extra }], 'maya', clock), false);
}
assert.equal(JSON.stringify({ catalog, bookings }), before, 'all commands preserve inputs and reservation price snapshot');
const profile = freeze({ coachId: 'maya', lessonOptions: catalog, rate: 100, customSpecialties: [], selectedCustomSpecialties: [], unknown: { data: [1] } });
const draft = replaceProfileFields(profile, { bio: 'Draft' }); draft.unknown.data.push(2); assert.deepEqual(profile.unknown.data, [1]);
const fields = { rate: '100', lessonOptions: catalog, servedRinks: ['A'], travelConditions: ' text ' };
const candidate = prepareProfileSave(profile, fields, pricing);
assert.equal(candidate.profile.travelConditions, 'text'); assert.equal(candidate.profile.rate, 100);
assert.deepEqual(candidate.profile.unknown, profile.unknown); assert.notEqual(candidate.profile.unknown, profile.unknown);
assert.equal(prepareProfileSave(profile, { ...fields, rate: 0 }, pricing).ok, false);
assert.equal(prepareProfileSave(profile, { ...fields, servedRinks: [] }, pricing).ok, false);
assert.equal(prepareProfileSave(profile, { ...fields, lessonOptions: [{ price: 1.111 }] }, pricing).ok, false);
const specialty = addProfileSpecialty(profile, ' Test '); assert.equal(specialty.ok, true);
assert.equal(addProfileSpecialty(specialty.draft, 'test').ok, false);
assert.equal(addProfileSpecialty(profile, 'a'.repeat(31)).ok, false);
assert.deepEqual(selectProfileSpecialty(specialty.draft, 'Test', false).selectedCustomSpecialties, []);
assert.deepEqual(removeProfileSpecialty(specialty.draft, 'Test').customSpecialties, []);
console.log('Profile domain PASS: pure frozen inputs, explicit clock, IDs, precision/default pricing, historical future-booking protection, unknown fields, isolated save candidates.');
