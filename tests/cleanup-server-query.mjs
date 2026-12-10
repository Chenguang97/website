import assert from 'node:assert/strict';
import { queryAvailability } from '../server/product/availability-query.mjs';
import { boundedDates, productTime } from '../server/product/business-values.mjs';
import { setup, now, date } from './product-domain-support/fixture.mjs';

const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const time = productTime('America/Phoenix');
const source = setup().store.readWorkspace().data;
source.slots = [{ id: 'first-source', coachId: 'coach1', date, start: '09:00', end: '10:00', location: 'Any served rink', booked: false, unknownPrivate: 'not public' }, { id: 'duplicate-source', coachId: 'coach1', date, start: '09:00', end: '10:00', location: 'Any served rink', booked: false }];
const data = freeze(source), before = JSON.stringify(data);
const input = freeze({ coachId: 'coach1', date, duration: 30 });
const offers = queryAvailability({ data, actor: { id: 's1', role: 'student' }, input, now, time });
assert.deepEqual(offers.map(row => [row.id, row.start, row.end, row.location, row.lessonId, row.price]), [
  ['first-source', '09:00', '09:30', 'A', 'l30', 60], ['first-source', '09:00', '09:30', 'B', 'l30', 60],
  ['first-source', '09:15', '09:45', 'A', 'l30', 60], ['first-source', '09:15', '09:45', 'B', 'l30', 60],
  ['first-source', '09:30', '10:00', 'A', 'l30', 60], ['first-source', '09:30', '10:00', 'B', 'l30', 60],
]);
for (const offer of offers) {
  assert.equal(Object.hasOwn(offer, 'key'), false); assert.equal(Object.hasOwn(offer, 'unknownPrivate'), false);
  assert.equal(offer.sourceSlotId, 'first-source'); assert.equal(offer.iceTicketIncluded, false); assert.equal(offer.iceTicketRequired, true);
  assert.equal(offer.matchingSessions.length, 1); assert.equal(offer.matchingSessions[0].ticketPrice, 15);
}
const blocked = { ...data, blockedExceptions: [{ id: 'closed', coachId: 'coach1', date, start: '09:00', end: '09:30', location: 'Unavailable' }] };
const remaining = queryAvailability({ data: blocked, actor: { id: 's1', role: 'student' }, input, now, time });
assert.deepEqual(remaining.map(row => [row.start, row.location]), [['09:30', 'A'], ['09:30', 'B']]);
offers[0].matchingSessions[0].name = 'Detached edit';
assert.equal(JSON.stringify(data), before, 'Query/results never mutate canonical source');
for (const [payload, role, code, status] of [
  [{ date: '2035-02-30' }, 'student', 'invalid-range', 422],
  [{ start: '2035-01-01', end: '2035-02-01' }, 'student', 'invalid-range', 422],
  [{ date, duration: 0 }, 'student', 'invalid', 422],
  [{ date, unknown: true }, 'student', 'invalid-field', 422],
  [{ date }, 'coach', 'forbidden', 403],
]) assert.throws(() => queryAvailability({ data, actor: { role }, input: payload, now, time }), error => error.code === code && error.status === status);
for (let days = 1; days <= 31; days++) assert.equal(boundedDates('2035-01-01', `2035-01-${String(days).padStart(2, '0')}`, 31).length, days);
assert.throws(() => boundedDates('2035-01-01', '2035-02-01', 31), error => error.code === 'invalid-range');
console.log('Cleanup server query PASS: final offer DTO order/first-source dedupe, real individual sessions/prices, blocked geometry, immutable input/detached results and strict 1..31/error/role boundaries.');
