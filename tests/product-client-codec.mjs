import assert from 'node:assert/strict';
import { serializeSlots, deserializeSlots, decodeSchedule } from '../js/domain/schedule-codec.mjs';
// Frozen expected legacy wire shape, independent of the moved field table.
const booked = { id: 'b1', coachId: 'real', date: '2035-01-08', start: '09:00', end: '09:30', location: 'A', note: '', lessonName: 'Historical', lessonDuration: 30, lessonPrice: 77.77, booked: true, student: { name: 'Existing', email: 'private@test' }, status: 'Confirmed', unknown: { nested: [1, 2] } };
const expected = ['b1', 'real', '2035-01-08', '09:00', '09:30', 'A', null, '', null, 'Historical', 30, 77.77, true, { name: 'Existing', email: 'private@test' }, { status: 'Confirmed', unknown: { nested: [1, 2] } }];
const extra = { version: 'overridden', unknownEnvelope: { keep: true }, slots: ['overridden'], scheduling: { unknownPlanning: { preserved: true } } };
const serialized = serializeSlots([booked], extra), packet = JSON.parse(serialized);
assert.deepEqual(packet.slots[0], expected); assert.equal(packet.version, 2); assert.deepEqual(packet.unknownEnvelope, extra.unknownEnvelope);
const decoded = decodeSchedule(serialized); assert.equal(decoded.readable, true); assert.equal(decoded.slots[0].status, 'Booked'); assert.equal(decoded.slots[0].availabilityLocation, 'A'); assert.equal(decoded.slots[0].lessonPrice, 77.77); assert.deepEqual(decoded.slots[0].unknown, booked.unknown);
assert.equal(booked.status, 'Confirmed'); assert.equal(Object.hasOwn(booked, 'availabilityLocation'), false);
const legacy = decodeSchedule(JSON.stringify([booked])); assert.deepEqual(legacy.slots, decoded.slots); assert.equal(legacy.envelope, null);
assert.equal(deserializeSlots({ version: 1, slots: [] }), null); assert.deepEqual(deserializeSlots({ version: 2, slots: [null, 'bad', expected] }), [booked]);
for (const raw of [undefined, '', 'bad-json', '{}', 'null', '[null]', '{"version":2,"slots":{}}']) assert.equal(decodeSchedule(raw).readable, false);
assert.deepEqual(decodeSchedule('[]').slots, []); assert.deepEqual(decodeSchedule('{"version":2,"slots":[]}').slots, []);
const specialExtra = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"keep":1},"unknown":{"keep":true},"id":"extra-wins"}');
const unusual = { version: 2, slots: [[...expected.slice(0,14), specialExtra]] };
const safe = deserializeSlots(unusual)[0]; assert.equal(Object.getPrototypeOf(safe), Object.prototype); assert.equal(Object.hasOwn(safe, '__proto__'), true); assert.equal(safe.id, 'extra-wins'); assert.equal({}.polluted, undefined);
assert.deepEqual(JSON.parse(serializeSlots([safe])).slots[0].at(-1).__proto__, { polluted: true });
console.log('Product client codec PASS: single portable pure module, exact v2 wire fixture, legacy/corrupt/empty/Confirmed/location, historic price and unknown envelope/row/planning metadata; safe __proto__ own-data construction.');
