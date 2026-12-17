import assert from 'node:assert/strict';
import { buildCoachBookingReadModel } from '../js/coach/bookings/queries.js';

const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const booking = (id, date, student, extra = {}) => ({ id, coachId: 'c', date, start: '09:00', end: '09:30', booked: true, student, location: 'Zoom', unknown: { retained: true }, ...extra });
const request = (id, extra = {}) => ({ id, coachId: 'c', type: 'booking-change', bookingId: 'b', student: { id: 's', name: 'Last request name' }, status: 'negotiating', waitingFor: 'coach', createdAt: '2030-01-01', expiresAt: '2031-01-01', events: [], proposal: { date: '2030-01-07', start: '09:00', end: '09:30' }, ...extra });
const first = booking('b', '2030-01-07', { id: 's', name: 'First' });
const slots = [
  first, booking('end', '2030-01-14', { id: 's', name: 'Later' }),
  booking('cancel', '2030-01-08', { id: 's', name: 'Cancelled last slot' }, { status: 'Cancelled' }),
  booking('foreign', '2030-01-07', { id: 's', name: 'Foreign' }, { coachId: 'other' }),
  booking('email', '2030-01-13', { email: ' Ada@Example.test ', name: 'Ada' }),
  booking('anonymous', '2030-01-06', { name: ' Legacy ' }),
  booking('id-email', '2030-01-07', { id: 'other-id', email: ' Ada@Example.test ', name: 'Ada' }),
];
const requests = [request('first'), request('tie'), request('new', { createdAt: '2030-01-02', student: { id: 's', name: 'Final' } }),
  request('expired', { expiresAt: '2030-01-01', student: { name: 'Expired record' } }),
  request('ended', { status: 'ended', endedAt: '2030-01-04', waitingFor: null, student: null }),
  request('foreign-request', { coachId: 'other', bookingId: 'foreign', student: { id: 'foreign' } }),
];
const snapshot = freeze({ slots, publishedSlots: slots, bookingRequests: requests, blockedExceptions: [{ coachId: 'c', date: '2030-01-07', start: '08:55', end: '09:05' }] });
const input = { snapshot, coachId: 'c', weekStart: '2030-01-07', clock: { at: new Date('2030-01-07T08:00:00') }, cancellationLeadMinutes: 0 };
const before = JSON.stringify(snapshot);
const model = buildCoachBookingReadModel(input);
assert.equal(JSON.stringify(snapshot), before);
assert.equal(model.students.find(s => s.key === 'id:s').name, 'Final');
assert.equal(model.students.find(s => s.key === 'id:s').weekCount, 1, 'Exclusive week end and cancellations never count');
assert.equal(model.students.find(s => s.key === 'email:ada@example.test').weekCount, 1);
assert.equal(model.students.find(s => s.key === 'legacy:legacy').weekCount, 0);
assert.equal(model.students.some(s => s.key === 'id:foreign'), false);
assert.equal(model.weekCount, 3);
assert.equal(model.activeChange('b').id, 'new');
assert.equal(model.request(requests[0]).conflict.id, 'id-email', 'Own linked booking excluded, next original conflict retained');
assert.equal(model.request(requests[3]).status, 'expired');
assert.equal(model.pendingCount, 3);
assert.equal(model.currentRequestCount, 3);
assert.deepEqual(model.requests.map(r => r.id), ['new', 'first', 'tie']);
assert.equal(model.slotAt('2030-01-07', 540), first, 'Original record order retained at overlap');
assert.equal(model.blockAt('2030-01-07', 540), snapshot.blockedExceptions[0]);
assert.equal(model.blockAt('2030-01-07', 545), undefined);
assert.throws(() => model.students.push({}));
assert.throws(() => { model.students[0].name = 'mutation'; });
assert.throws(() => model.groups[0].slots.pop());
assert.throws(() => { model.bookings[0].unknown.retained = false; });
assert.throws(() => model.blocksOn('2030-01-07').pop());
const filtered = buildCoachBookingReadModel({ ...input, studentKeys: ['id:s'], requestStudentKeys: ['legacy:expired record'] });
assert.deepEqual(filtered.bookings.map(b => b.id), ['b', 'end']);
assert.equal(filtered.weekCount, 1);
assert.deepEqual(filtered.requests.map(r => r.id), []);
assert.deepEqual(filtered.historyRequests.map(r => r.id), ['expired']);
assert.equal(filtered.visibleRequest('expired').id, 'expired', 'History requests stay selectable');
assert.equal(filtered.pendingCount, 3);
assert.equal(filtered.visiblePendingCount, 0);
const history = buildCoachBookingReadModel({ ...input, period: 'past' });
assert.deepEqual(history.bookings.map(b => b.id), ['cancel', 'anonymous']);
assert.deepEqual(history.historyRequests.map(r => r.id), ['ended', 'expired']);
const tied = buildCoachBookingReadModel({ ...input, snapshot: { ...snapshot, bookingRequests: requests.slice(0, 2) } });
assert.equal(tied.activeChange('b').id, 'first', 'Stable tie uses first original record');
const updated = buildCoachBookingReadModel({ ...input, snapshot: { ...snapshot, bookingRequests: [request('update', { createdAt: '2030-01-03', waitingFor: 'student' })], publishedSlots: [booking('new-conflict', '2030-01-07', { id: 's2' })] } });
assert.equal(updated.activeChange('b').id, 'update');
assert.equal(updated.request(updated.requests[0]).conflict.id, 'new-conflict');
assert.equal(updated.studentWaitingCount, 1);
assert.equal(model.activeChange('b').id, 'new', 'An earlier projection stays bound to its own immutable snapshot');
const cutoff = buildCoachBookingReadModel({ ...input, clock: { at: new Date('2030-01-07T09:00:00') } });
assert.equal(cutoff.booking(first).cancellation.allowed, true);
const after = buildCoachBookingReadModel({ ...input, clock: { at: new Date('2030-01-07T09:00:00.001') } });
assert.equal(after.booking(first).cancellation.allowed, false);

const malformedSelf = { ...first, start: null, end: null };
const selfOnly = buildCoachBookingReadModel({ ...input, snapshot: { ...snapshot, slots: [], publishedSlots: [malformedSelf], bookingRequests: [requests[0]] } });
assert.equal(selfOnly.request(requests[0]).conflict, null, 'Original lazy self-exclusion remains valid for legacy malformed time types');
assert.doesNotThrow(() => buildCoachBookingReadModel({ ...input, snapshot: { ...snapshot, publishedSlots: [malformedSelf], bookingRequests: [] } }));

// Count actual record accesses rather than machine-dependent milliseconds.
// Thousands of students and cards must never re-enumerate global snapshots.
let slotReads = 0, requestReads = 0;
const manySlots = Array.from({ length: 12000 }, (_, i) => {
  const record = booking(`b${i}`, `2030-01-${String(7 + i % 7).padStart(2, '0')}`, { id: `s${i}`, name: `Student ${i}` });
  return new Proxy(record, { get(target, key) { if (key === 'coachId') slotReads++; return target[key]; } });
});
const manyRequests = Array.from({ length: 12000 }, (_, i) => new Proxy(request(`r${i}`, { bookingId: `b${i}`, proposal: { date: '2030-01-07', start: '09:00', end: '09:30' }, student: { id: `s${i}` } }), { get(target, key) { if (key === 'coachId') requestReads++; return target[key]; } }));
const large = buildCoachBookingReadModel({ ...input, snapshot: { slots: manySlots, publishedSlots: manySlots, bookingRequests: manyRequests, blockedExceptions: [] } });
assert.equal(large.students.length, 12000);
assert.equal(slotReads, 24000, 'Exactly one visit per draft/published record');
assert.equal(requestReads, 12000);
const reads = [slotReads, requestReads];
for (const card of large.bookings) {
  assert.equal(large.activeChange(card.id).bookingId, card.id);
  assert(large.booking(card));
}
for (const card of large.requests) assert(large.request(card).conflict);
assert.deepEqual([slotReads, requestReads], reads, 'Card lookups never revisit source records');
// Independently express the former first-in-input conflict selection, covering
// unsorted intervals, exact boundaries, self exclusion, NaN and inverted ranges.
let seed = 419;
const random = n => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
const time = minute => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`;
const published = Array.from({ length: 400 }, (_, i) => booking(`oracle${i}`, '2030-01-07', {}, { start: i % 19 ? time(random(1441)) : 'bad', end: time(random(1441)) }));
const probes = Array.from({ length: 400 }, (_, i) => request(`probe${i}`, { bookingId: `oracle${random(400)}`, proposal: { date: '2030-01-07', start: time(random(1441)), end: time(random(1441)) } }));
const indexed = buildCoachBookingReadModel({ ...input, snapshot: { ...snapshot, publishedSlots: published, bookingRequests: probes } });
const minute = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
for (const probe of probes) {
  const expected = published.find(slot => slot.id !== probe.bookingId && minute(slot.start) < minute(probe.proposal.end) && minute(slot.end) > minute(probe.proposal.start)) || null;
  assert.equal(indexed.request(probe).conflict, expected);
}
console.log('Coach booking queries PASS: immutable projections, identity/overwrite/ties/week/cancel/expiry/scopes/conflict/cutoff and 12k students+12k record-index lookups.');
