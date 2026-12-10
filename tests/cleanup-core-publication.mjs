import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compileAvailabilitySubmission } from '../js/domain/availability-publication.mjs';
const coachId = 'coach';
const planning = { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [] };
const lesson = { id: 'lesson', name: 'Actual lesson', duration: 30, price: 71.25 };
function context(raw, saved = raw) {
  return { draft: { slots: raw, scheduling: planning, blockedExceptions: [] },
    published: { slots: saved, scheduling: planning, blockedExceptions: [] },
    profile: { lessonOptions: [lesson] }, lesson };
}
const row = (id, extra = {}) => ({ id, coachId, date: '2040-01-02', start: '09:07', end: '10:13', location: 'Zoom', booked: false, ...extra });
const raw = [row('same', { note: '', unsent: { keep: true } }), row('same', { note: 'second duplicate' }),
  row('omitted', { unknown: 'saved' }), row('foreign', { coachId: 'other' })];
const saved = [row('same', { note: 'older' }), row('omitted', { unknown: 'saved' }), raw[3]];
const payload = { openSlots: [{ id: 'same', date: '2040-01-02', start: '09:07', end: '10:13', location: 'Zoom' },
  { date: '2040-01-02', start: '09:07', end: '10:13', location: 'Zoom', note: '' }],
  planning: { locks: [{ id: 'lock', date: '2040-01-02', start: '12:00', end: '12:30' }] } };
const before = JSON.stringify([raw, saved, payload]);
const actual = compileAvailabilitySubmission(context(raw, saved), coachId, payload);
assert.equal(JSON.stringify([raw, saved, payload]), before);
assert.equal(actual.ok, true);
assert(!actual.availability.slots.some(item => item.unsent));
assert.equal(actual.availability.slots.filter(item => item.id === 'same').length, 2);
const digest = createHash('sha256').update(JSON.stringify(actual)).digest('hex');
const expected = '0438bef7b474e7b2cccb3ccb951d355268baf560e4f77b342231710274d7e415';
assert.equal(digest, expected, 'Baseline output preserves duplicate IDs, sparse/no-ID legacy DTO, key order, foreign/omitted records and unknown data');

// Non-string/falsey IDs are legacy values. Strict matching must not become
// string coercion, Map-last-wins, or Map's NaN-equals-NaN for planning records.
const objectId = { legacy: true };
const legacyIds = [7, '7', true, false, 0, '', null, undefined, NaN, objectId];
const legacyCases = legacyIds.map(id => {
  const first = row(id, { lessonPrice: lesson.price, student: null, note: '' });
  const second = row(id, { note: 'duplicate', lessonName: 'different' });
  return compileAvailabilitySubmission(context([first, second], []), coachId, {
    openSlots: [{ id, date: first.date, start: first.start, end: first.end, location: first.location }],
    planning: { locks: [{ id, date: first.date, start: '12:00', end: '12:30' }] },
  });
});
const legacyDigest = createHash('sha256').update(JSON.stringify(legacyCases)).digest('hex');
assert.equal(legacyDigest, '36c22ec4fa189d8e5fe54702f22e9449bd03ab033271c13e406f12958377e53b');

const count = 1600;
let idReads = 0;
const records = Array.from({ length: count }, (_, index) => {
  const value = row(`open-${index}`);
  Object.defineProperty(value, 'id', { enumerable: true, get() { idReads++; return `open-${index}`; } });
  return value;
});
const wire = records.map(({id,date,start,end,location}) => ({id,date,start,end,location}));
idReads = 0;
const result = compileAvailabilitySubmission(context(records), coachId, { openSlots: wire });
assert.equal(result.availability.slots.length, count);
console.log(JSON.stringify({ count, idReads }));
assert(idReads < count * 40, 'Publication must index identified raw records once, rather than scan every record for every DTO row');
console.log('Cleanup publication PASS: baseline characterization, sparse/duplicate/unknown behavior, input immutability and linear identified-row lookup.');
