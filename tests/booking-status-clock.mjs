import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCoachBookingReadModel } from '../js/coach/bookings/queries.js';
import { createZonedWallTime } from '../js/domain/zoned-wall-time.mjs';
import { isCancelledBooking, isPastBooking } from '../js/domain/scheduling.mjs';
import { getBookingStatusLabel } from '../js/ui/booking-status.js';

if (!process.argv.includes('--child')) {
  let failures = 0;
  for (const zone of ['America/Phoenix', 'America/New_York', 'Asia/Tokyo']) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child', ...process.argv.slice(2)], { env: { ...process.env, TZ: zone }, encoding: 'utf8' });
    console.log(zone, result.status, result.stdout, result.stderr);
    if (result.status !== 0) failures++;
  }
  assert.equal(failures, 0, 'All three process timezones must agree with the product clock');
} else {
  const booking = { id: 'future', coachId: 'maya', booked: true, date: '2035-01-08', start: '09:00', end: '09:30', location: 'A', status: 'Booked', student: { name: 'A' }, lessonPrice: 77.25, unknown: { keep: true } };
  const time = createZonedWallTime('America/Phoenix');
  const project = (slot, at, instant = time.instant, zone = 'America/Phoenix') => buildCoachBookingReadModel({ snapshot: { slots: [slot], publishedSlots: [slot], bookingRequests: [], blockedExceptions: [] }, coachId: 'maya', weekStart: '2035-01-08', cancellationLeadMinutes: 0, clock: { service: Boolean(instant), timeZone: zone, at: new Date(at), instant } }).booking(slot);
  const facts = project(booking, '2035-01-08T15:15:00Z');
  console.log(JSON.stringify({ processTimeZone: process.env.TZ, productTimeZone: 'America/Phoenix', instant: '2035-01-08T15:15:00Z', facts }));
  assert.equal(facts.past, false);
  assert.equal(facts.cancellation.allowed, true);
  assert.equal(facts.status, '预约成功', 'Upcoming authoritative booking must not be labeled ended by the client machine time zone');
  if (!process.argv.includes('--repro-only')) {
    const before = JSON.stringify(booking);
    for (const [at, past] of [['2035-01-08T15:15:00Z', false], ['2035-01-08T16:15:00Z', false], ['2035-01-08T16:30:00Z', false], ['2035-01-08T16:30:00.001Z', true]]) {
      const result = project(booking, at);
      assert.equal(result.past, past);
      assert.equal(result.status, past ? '已结束' : '预约成功');
    }
    for (const [zone, slot, end] of [
      ['America/Phoenix', { ...booking, date: '2034-12-31', start: '23:30', end: '24:00' }, '2035-01-01T07:00:00Z'],
      ['America/New_York', { ...booking, date: '2035-03-11', start: '03:00', end: '03:30' }, '2035-03-11T07:30:00Z'],
      ['America/New_York', { ...booking, date: '2035-11-04', start: '02:00', end: '02:30' }, '2035-11-04T07:30:00Z'],
      ['Asia/Tokyo', { ...booking, date: '2035-01-01', start: '00:00', end: '00:30' }, '2034-12-31T15:30:00Z'],
    ]) {
      const instant = createZonedWallTime(zone).instant;
      assert.equal(instant(slot.date, slot.end).toISOString(), new Date(end).toISOString());
      for (const offset of [-1, 0, 1]) {
        const result = project(slot, new Date(Date.parse(end) + offset), instant, zone);
        assert.equal(result.past, offset > 0);
        assert.equal(result.status, offset > 0 ? '已结束' : '预约成功');
      }
    }
    for (const status of ['Booked', 'booked', 'Confirmed', 'confirmed', 'Pending', 'pending', 'Cancelled', 'cancelled', 'CANCELLED', ' cancelled ', 'Custom', 'BOOKED', '', null, undefined, 0]) {
      const slot = { ...booking, status };
      for (const past of [false, true]) {
        const cancelled = isCancelledBooking(slot);
        const mapped = ['Booked', 'booked', 'Confirmed', 'confirmed', 'Pending', 'pending'].includes(status) ? '预约成功' : status || '预约成功';
        assert.equal(getBookingStatusLabel({ status, past, cancelled }), cancelled ? '已取消' : past ? '已结束' : mapped);
      }
      // Local mode retains host-local parsing; the formatter receives its result
      // explicitly rather than trying to guess a product zone.
      for (const at of ['2035-01-08T15:15:00Z', '2035-01-09T00:00:00Z']) {
        const now = new Date(at), past = isPastBooking(slot, now);
        assert.equal(project(slot, now, null, null).status, getBookingStatusLabel({ status, past, cancelled: isCancelledBooking(slot) }));
      }
    }
    const NativeDate = globalThis.Date;
    try {
      globalThis.Date = class { constructor() { throw new Error('Formatter must not read a clock'); } };
      assert.equal(getBookingStatusLabel({ status: 'Booked', past: false, cancelled: false }), '预约成功');
      assert.equal(getBookingStatusLabel({ status: 'Custom', past: true, cancelled: true }), '已取消');
    } finally { globalThis.Date = NativeDate; }
    assert.equal(JSON.stringify(booking), before, 'Formatting/projection never changes booking facts or unknown fields');
    console.log('Status clock PASS: product/local, exact end, midnight/year, valid DST, mappings and unchanged booking.');
  }
}
