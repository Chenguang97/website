import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZonedWallTime, ZonedWallTimeError } from '../js/domain/zoned-wall-time.mjs';
import { productTime, BusinessError } from '../server/product/business-values.mjs';
import { getCancellationEligibility } from '../js/domain/booking-policy.mjs';
import { isPastBooking } from '../js/domain/scheduling.mjs';
import { calculateRequestExpiry, getBookingRequestStatus, bookingRequestDurationMs, extendBookingRequest, proposeBookingRequestVersion } from '../js/domain/booking-requests.mjs';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { setup, open } from './product-domain-support/fixture.mjs';

// No Git oracle, HTTP listener, Date replacement or process-wide timezone changes.
if (!process.argv.includes('--child')) {
  for (const zone of ['America/Phoenix', 'America/New_York', 'Asia/Tokyo']) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child'], {
      env: { ...process.env, TZ: zone }, encoding: 'utf8', timeout: 30_000,
    });
    assert.equal(result.status, 0, `${zone}\n${result.stdout}\n${result.stderr}\n${result.error || ''}`);
    process.stdout.write(result.stdout);
  }
  console.log('Product timezone PASS: three independent process timezones, pure/server/core service and legacy boundaries.');
} else {
  const at = new Date('2026-11-17T15:00:00Z');
  const time = createZonedWallTime('America/Phoenix');
  assert.equal(productTime().timeZone, undefined, 'Existing B wrapper keeps its original Intl argument contract');
  assert.deepEqual(productTime().wall(at), createZonedWallTime(Intl.DateTimeFormat().resolvedOptions().timeZone).wall(at));
  assert.deepEqual(time.wall(at), { date: '2026-11-17', time: '08:00', second: 0 });
  assert.equal(time.instant('2026-11-18', '09:07').toISOString(), '2026-11-18T16:07:00.000Z');
  assert.equal(time.instant('2026-11-17', '24:00').toISOString(), '2026-11-18T07:00:00.000Z');
  assert.equal(time.currentMinute(new Date('2026-11-17T15:00:01Z')), 481);
  const ny = createZonedWallTime('America/New_York');
  const lordHowe = createZonedWallTime('Australia/Lord_Howe');
  assert.equal(lordHowe.instant('2026-07-01', '09:07').toISOString(), '2026-06-30T22:37:00.000Z');
  assert.equal(lordHowe.instant('2026-07-01', '24:00').toISOString(), '2026-07-01T13:30:00.000Z');
  for (const [date, value] of [['2026-03-08', '02:30'], ['2026-11-01', '01:30']]) {
    assert.throws(() => ny.instant(date, value), error => error instanceof ZonedWallTimeError && error.code === 'ambiguous-time');
    assert.throws(() => productTime('America/New_York').instant(date, value), error => error instanceof BusinessError
      && error.code === 'ambiguous-time' && error.status === 422 && error.message === '该本地时间不存在或有夏令时歧义，请选择明确时段。');
  }
  assert.throws(() => lordHowe.instant('2026-10-04', '02:15'), error => error.code === 'ambiguous-time');
  assert.throws(() => lordHowe.instant('2026-04-05', '01:45'), error => error.code === 'ambiguous-time');
  assert.throws(() => productTime('Bad/Zone'), error => error.code === 'timezone' && error.status === 500 && error.message === '产品时区配置无效。');
  assert.throws(() => productTime('America/Phoenix').instant('2026-02-30', '10:00'), error => error.code === 'invalid-range' && error.status === 422 && error.message === '日期或时间无效。');
  for (const zone of [undefined, null, '', 'Bad/Zone']) assert.throws(() => createZonedWallTime(zone), error => error.code === 'timezone');

  const booking = { booked: true, date: '2026-11-18', start: '09:00', end: '09:30', unknown: { keep: true }, lessonPrice: 77.25 };
  const before = structuredClone(booking);
  const cutoff = Date.parse('2026-11-17T16:00:00Z');
  for (const [offset, expected] of [[-1, true], [0, true], [1, false]]) {
    const result = getCancellationEligibility(booking, new Date(cutoff + offset), 1440, time.instant);
    assert.equal(result.allowed, expected);
    assert.equal(result.cutoff.getTime(), cutoff);
  }
  assert.equal(isPastBooking({ date: '2026-11-17', end: '09:30' }, at, time.instant), false);
  const proposal = { date: '2026-11-18', start: '09:00' };
  assert.equal(calculateRequestExpiry(at, proposal, time.instant), '2026-11-18T16:00:00.000Z');
  assert.equal(calculateRequestExpiry(at, { date: '2026-12-01', start: '09:00' }, time.instant), new Date(at.getTime() + bookingRequestDurationMs).toISOString());
  // Three days is elapsed time across DST, not three local date increments.
  const dstFrom = new Date('2026-03-07T15:00:00Z');
  assert.equal(calculateRequestExpiry(dstFrom, { date: '2026-03-20', start: '09:00' }, ny.instant), '2026-03-10T15:00:00.000Z');
  for (const [offset, status] of [[-1, 'negotiating'], [0, 'expired'], [1, 'expired']]) {
    assert.equal(getBookingRequestStatus({ status: 'negotiating', expiresAt: '2026-11-18T16:00:00Z' }, new Date(Date.parse('2026-11-18T16:00Z') + offset)), status);
  }
  assert.deepEqual(booking, before);
  const negotiating = { status: 'negotiating', expiresAt: '2026-11-17T18:00:00Z', proposal: { ...proposal, version: 1 }, events: [] };
  const requestSnapshot = structuredClone(negotiating);
  assert.equal(extendBookingRequest(negotiating, 'coach', at, time.instant).expiresAt, '2026-11-18T16:00:00.000Z');
  const counter = proposeBookingRequestVersion(negotiating, { ...proposal, start: '09:07', price: 77.25 }, 'coach', at, time.instant);
  assert.equal(counter.expiresAt, '2026-11-18T16:07:00.000Z');
  assert.equal(counter.proposal.version, 2);
  assert.equal(counter.proposal.price, 77.25);
  assert.deepEqual(negotiating, requestSnapshot);


  // Exercise the actual B command boundary (memory adapter, no IO/server).
  for (const offset of [-1, 0, 1]) {
    const { command, store } = setup({ slots: [open('near', '10:00', '12:00', 'A', 'coach1', '2035-01-01')] });
    const now = new Date(Date.parse('2035-01-01T15:00Z') + offset);
    const call = () => command('s1', 'book', { slotId: 'near', lessonId: 'l30' }, { now });
    if (offset > 0) {
      const before = store.inspect();
      assert.throws(call, error => error.code === 'booking-lead');
      assert.deepEqual(store.inspect(), before);
    } else assert(call().result.bookingId);
  }

  const configPort = await import('../js/core/config.js');
  const utils = await import('../js/core/utils-data.js');
  const { captureProductClock } = await import('../js/core/product-clock.js');
  const localSeed = new Date('2026-03-08T00:30:00Z');
  const oldOffset = new Date(localSeed); oldOffset.setDate(oldOffset.getDate() + 1);
  // Local mode: "today" is the process-local calendar date (same clock as the current minute).
  const localDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  assert.equal(utils.todayIso(1, localSeed), localDate(oldOffset));
  const lateFriday = new Date('2026-11-21T02:00Z');
  assert.equal(utils.todayIso(0, lateFriday), localDate(lateFriday));
  assert.equal(utils.nextWeekdayIso(0, lateFriday), localDate(lateFriday) === '2026-11-20' ? '2026-11-20' : '2026-11-23');
  assert.equal(getCancellationEligibility(booking, at).cutoff.toISOString(), new Date(new Date('2026-11-18T09:00').getTime() - 86400000).toISOString());
  assert.equal(calculateRequestExpiry(at, proposal), new Date('2026-11-18T09:00').toISOString());
  assert.equal(isPastBooking({ date: '2026-11-17', end: '09:30' }, at), new Date('2026-11-17T09:30') < at);
  assert.equal(utils.isPastCalendarCell('2026-11-17', 540, at), new Date('2026-11-17T09:30') < at);
  const { withTravelPresets, travelPresetsFor } = await import('../js/core/rink-catalog.js');
  const config = createSchedulingConfig(['A', 'B']);
  assert.equal(withTravelPresets(config).travelRules.length, 2, 'Static demo still has route presets');

  let context = { mode: 'service', service: true, user: { id: 'coach-user', coachId: 'coach', role: 'coach', status: 'active' } };
  let bootstrap = null;
  configPort.connectServiceSource({
    readContext: () => context, readSession: () => ({ user: context.user }), readBootstrap: () => bootstrap,
    readPublicCoachProfiles: () => [],
  });
  const notReady = error => error.code === 'service-timezone-unavailable';
  assert.throws(() => captureProductClock(at), notReady);
  const manual = { from: 'A', to: 'B', days: [0], start: '00:00', end: '24:00', minutes: 19, source: 'manual', unknown: 1 };
  const storedPreset = { ...manual, from: 'B', to: 'A', minutes: 23, source: 'platform-preset' };
  config.travelRules = [manual, storedPreset];
  const data = { schemaVersion: 1, coachProfiles: { coach: { name: 'Real', servedRinks: ['A', 'B'], rate: 90, lessonOptions: [] } },
    slots: [], blockedExceptions: [], bookingRequests: [{ id: 'request', coachId: 'coach', status: 'negotiating', expiresAt: '2020-01-01T00:00:00Z', proposal }],
    scheduling: { configs: { coach: config }, locks: [], blocks: [], templates: [], dateOverrides: [], generatedConfigFingerprints: {}, suggestions: [] },
    rinks: [{ name: 'A' }, { name: 'B' }], freestyleSessions: [] };
  bootstrap = { service: true, user: context.user, revision: 1, data, capabilities: {} };
  assert.throws(() => captureProductClock(at), notReady);
  bootstrap.capabilities = { timeZone: 'Bad/Zone' };
  assert.throws(() => utils.todayIso(0, at), notReady);
  bootstrap.capabilities = { timeZone: 'America/Phoenix' };
  configPort.synchronizeServiceIdentity();
  assert.equal(captureProductClock(at).now.getHours(), 8);
  for (const [instant, today, tomorrow, next] of [
    ['2026-11-21T02:00Z', '2026-11-20', '2026-11-21', '2026-11-20'],
    ['2026-11-21T07:00Z', '2026-11-21', '2026-11-22', '2026-11-23'],
    ['2027-01-01T02:00Z', '2026-12-31', '2027-01-01', '2026-12-31'],
    ['2028-03-01T02:00Z', '2028-02-29', '2028-03-01', '2028-02-29'],
  ]) {
    const now = new Date(instant);
    assert.equal(utils.todayIso(0, now), today);
    assert.equal(utils.todayIso(1, now), tomorrow);
    assert.equal(utils.nextWeekdayIso(0, now), next);
  }
  assert.equal(utils.isPastCalendarCell('2026-11-17', 9 * 60, at), false);
  assert.strictEqual(withTravelPresets(config, ['Admin new rink']), config, 'Service does not regenerate or delete stored route rules');
  assert.deepEqual(travelPresetsFor(['A', 'B', 'Admin new rink']), []);
  const rules = await import('../js/core/scheduling-rules.js');
  const { getBookingLessonOptions } = await import('../js/core/bookings.js');
  const { readScheduleState } = await import('../js/core/state.js');
  const requests = await import('../js/core/booking-requests.js');
  const oldContext = rules.captureSchedulingContext('coach', 'draft', at);
  assert.equal(oldContext.today, '2026-11-17');
  assert.equal(oldContext.now.getHours(), 8);
  assert.deepEqual(oldContext.config.travelRules, config.travelRules);
  assert.equal(rules.getCoachOptimizationInputs('coach', ['2026-11-17'], config, at)[0].currentMinute, 480);
  assert.equal(rules.getCoachOptimizationInputs('coach', ['2026-11-17'], config, at)[0].currentMinute, 480);
  assert.equal(rules.getCoachOptimizationInputs('coach', ['2026-11-17'], config, at)[0].notBefore, 480);
  assert.equal(rules.getCoachOptimizationInputs('coach', ['2026-11-17'], config, at)[0].currentMinute, 480);
  assert.equal(rules.captureSchedulingOperation('coach', { now: at }).optimizationInput('2026-11-17').currentMinute, 480);
  assert.equal(rules.getBookingCancellationEligibility({ ...booking, coachId: 'coach' }, at).cutoff.toISOString(), '2026-11-17T16:00:00.000Z');
  assert.equal(rules.isPastStudentBooking({ date: '2026-11-17', end: '09:30' }, at), false);
  assert.deepEqual(getBookingLessonOptions('coach'), [], 'Real empty catalog cannot become a paid demo lesson');
  const requestBefore = readScheduleState().bookingRequests;
  assert.equal(requests.synchronizeExpiredBookingRequestsResult(at).ok, true);
  assert.equal(requests.extendCoachBookingRequestResult('request', at).reason, 'service');
  assert.equal(requests.counterCoachBookingRequestResult('request', proposal, at).reason, 'service');
  assert.strictEqual(readScheduleState().bookingRequests, requestBefore, 'No browser service expiry commit');
  bootstrap = { ...bootstrap, data: { ...data, rinks: [...data.rinks, { name: 'Admin new rink' }] } };
  configPort.synchronizeServiceIdentity();
  assert.deepEqual(rules.captureSchedulingContext('coach', 'draft', at).locations, ['A', 'B', 'Admin new rink']);
  assert.deepEqual(oldContext.locations, ['A', 'B'], 'A captured operation keeps its directory snapshot');
  context = { ...context, user: { ...context.user, id: 'different-user' } };
  assert.throws(() => captureProductClock(at), notReady, 'Foreign-actor bootstrap is not usable');
  context = { ...context, user: bootstrap.user, reloadRequired: true };
  assert.throws(() => captureProductClock(at), notReady);
  context = { ...context, reloadRequired: false };
  bootstrap = { ...bootstrap, capabilities: { timeZone: 'Asia/Tokyo' } };
  assert.equal(captureProductClock(at).today, '2026-11-18', 'No stale timezone cache');
  bootstrap = null;
  assert.throws(() => captureProductClock(at), notReady, 'Lost session metadata cannot reuse a previous formatter');
  console.log(`${process.env.TZ}: wall/instant + DST/24:00 + cutoff/lead/expiry + legacy + service binder + routes/catalog/lessons + metadata lifecycle PASS`);
}
