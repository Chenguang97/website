import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const zones = ['UTC', 'America/Phoenix', 'America/New_York', 'Asia/Shanghai', 'Pacific/Auckland', 'Pacific/Apia'];
const fixedInstant = '2026-03-08T00:30:00Z';
const childMode = process.argv[2];
if (!childMode) {
  const results = [];
  for (const zone of zones) {
    const cases = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--cases'], { env: { ...process.env, TZ: zone }, encoding: 'utf8', timeout: 5000 });
    // An independent watchdog reaches the weekend loop even when another case fails.
    const weekend = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--weekend'], { env: { ...process.env, TZ: zone }, encoding: 'utf8', timeout: 2000 });
    results.push({ zone, cases: cases.status, weekend: weekend.status, timeout: weekend.error?.code === 'ETIMEDOUT' });
    if (cases.status !== 0) console.error(zone, cases.stderr || cases.error);
    if (weekend.status !== 0) console.error(zone, weekend.stderr || weekend.error);
  }
  console.log(JSON.stringify(results));
  assert.ok(results.every(row => row.cases === 0 && row.weekend === 0 && !row.timeout), 'Date-only arithmetic and bounded weekend progression must pass in every timezone');
  console.log('Calendar date PASS: six startup timezones, fixed clock, DST/month/year/leap/weekend/Apia skipped civil day; compatibility fixture/today policy/local instant/cancellation/factory and datepicker model retained.');
} else {
  const NativeDate = globalThis.Date;
  globalThis.Date = class extends NativeDate {
    constructor(...args) {
      super(...(args.length ? args : [fixedInstant]));
    }
    static now() {
      return new NativeDate(fixedInstant).getTime();
    }
  };
  try {
    const core = await import('../js/core/utils-data.js');
    const primitives = await import('../js/domain/calendar-primitives.mjs');
    if (childMode === '--weekend') {
      assert.equal(core.nextWeekdayIso(), '2026-03-09');
      // The fixed instant is local Saturday 2026-03-07 in the Americas and Sunday 03-08 elsewhere.
      const localSaturday = ['America/Phoenix', 'America/New_York'].includes(process.env.TZ);
      assert.equal(core.nextWeekdayIso(-1), localSaturday ? '2026-03-06' : '2026-03-09');
      assert.equal(core.nextWeekdayIso(1), '2026-03-09');
    } else {
      for (const date of ['0000-02-29', '9999-12-31']) assert.equal(core.addDaysIso(date, 0), date);
      assert.equal(core.addDaysIso('0099-12-31', 1), '0100-01-01');
      const dates = ['1900-02-28', '2000-02-29', '2026-03-08', '2026-11-01', '2035-01-01', '2011-12-30'];
      for (const date of dates) {
        assert.equal(core.addDaysIso(date, 0), date, `${date} + 0`);
        for (const offset of [-370, -31, -7, -1, 1, 7, 31, 370]) {
          assert.equal(core.addDaysIso(core.addDaysIso(date, offset), -offset), date, `${date} round trip ${offset}`);
        }
      }
      for (const [start, offset, expected] of [
        ['2024-02-28', 1, '2024-02-29'], ['2024-02-29', 1, '2024-03-01'],
        ['1900-02-28', 1, '1900-03-01'], ['2000-02-28', 1, '2000-02-29'],
        ['2035-01-01', -1, '2034-12-31'], ['2034-12-31', 1, '2035-01-01'],
        ['2026-03-07', 2, '2026-03-09'], ['2026-03-09', -2, '2026-03-07'],
        ['2026-10-31', 2, '2026-11-02'], ['2026-11-02', -2, '2026-10-31'],
        ['2026-04-04', 2, '2026-04-06'], ['2026-09-26', 2, '2026-09-28'],
        ['2011-12-29', 1, '2011-12-30'], ['2011-12-30', 1, '2011-12-31'],
      ]) assert.equal(core.addDaysIso(start, offset), expected);
      for (const [date, expected] of [
        ['2035-01-01', '2035-01-01'], ['2026-03-07', '2026-03-02'],
        ['2026-03-08', '2026-03-02'], ['2026-03-09', '2026-03-09'],
        ['2025-01-01', '2024-12-30'], ['2000-01-01', '1999-12-27'], ['2011-12-30', '2011-12-26'],
      ]) assert.equal(core.startOfWeekIso(date), expected);
      for (const [date, weekday] of [['2035-01-01', 1], ['2026-03-07', 6], ['2026-03-08', 0], ['2011-12-30', 5]]) {
        assert.equal(core.weekdayIndex(date), weekday);
        assert.equal(core.isWeekday(date), weekday >= 1 && weekday <= 5);
        assert.equal(primitives.dayOf(date), (weekday + 6) % 7);
      }
      const rangeCases = [
        ['2024-02-28', '2024-03-01', ['2024-02-28', '2024-02-29', '2024-03-01']],
        ['2026-03-07', '2026-03-10', ['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']],
        ['2026-10-31', '2026-11-02', ['2026-10-31', '2026-11-01', '2026-11-02']],
        ['2011-12-29', '2011-12-31', ['2011-12-29', '2011-12-30', '2011-12-31']],
        ['0000-02-29', '0000-03-01', ['0000-02-29', '0000-03-01']],
      ];
      for (const [start, end, expected] of rangeCases) assert.deepEqual(primitives.datesInRange(start, end), expected);
      for (const [start, end] of [
        ['', '2035-01-01'], ['invalid', '2035-01-01'], ['2035-01-01', 'invalid'],
        ['2026-02-30', '2026-03-01'], ['2100-02-29', '2100-03-01'],
        ['2026-03-03', '2026-03-02'], ['2026-1-01', '2026-01-02'],
        ['2035-01-01T00:00:00Z', '2035-01-02'], [null, '2035-01-01'], [undefined, '2035-01-01'],
      ]) assert.deepEqual(primitives.datesInRange(start, end), []);
      assert.equal(primitives.dayOf('2026-02-30'), 0, 'unchecked dayOf retains its legacy rollover semantics');
      assert.ok(Number.isNaN(primitives.dayOf('invalid')));
      assert.equal(primitives.minuteOf('24:00'), 1440);
      assert.ok(Number.isNaN(primitives.minuteOf('24:01')));
      assert.equal(primitives.looseMinuteOf('9:7'), 547);
      assert.equal(primitives.recordMinuteOf('09:07'), 547);
      assert.equal(primitives.timeOf(547), '09:07');

      const compatibility = JSON.parse(readFileSync(new URL('./fixtures/calendar-date-compatibility.json', import.meta.url), 'utf8'))[process.env.TZ];
      assert.deepEqual([-1, 0, 1, 2].map(offset => core.todayIso(offset)), compatibility.today, 'today is the device-local calendar date (same wall clock as the current minute)');
      const invalid = {
        stringOffset: () => core.addDaysIso('2035-01-15', '1'),
        zeroStringOffset: () => core.addDaysIso('2035-01-15', '0'),
        nullOffset: () => core.addDaysIso('2035-01-15', null),
        fractionalOffset: () => core.addDaysIso('2035-01-15', 1.5),
        undefinedOffset: () => core.addDaysIso('2035-01-15', undefined),
        nanOffset: () => core.addDaysIso('2035-01-15', NaN),
        badDateAdd: () => core.addDaysIso('invalid', 0),
        rolloverDateAdd: () => core.addDaysIso('2026-02-30', 0),
        rolloverWeek: () => core.startOfWeekIso('2026-02-30'),
        badWeek: () => core.startOfWeekIso('invalid'),
        badWeekday: () => core.weekdayIndex('invalid'),
        badIsWeekday: () => core.isWeekday('invalid'),
        symbolDate: () => core.weekdayIndex(Symbol('date')),
      };
      for (const [name, call] of Object.entries(invalid)) {
        let actual;
        try {
          const value = call();
          actual = { value: Number.isNaN(value) ? '<NaN>' : value };
        } catch (error) {
          actual = { error: error.name };
        }
        assert.deepEqual(actual, compatibility.invalid[name], `${name} must not be normalized by the valid-date fix`);
      }
      const past = { UTC: true, 'America/Phoenix': false, 'America/New_York': false, 'Asia/Shanghai': true, 'Pacific/Auckland': true, 'Pacific/Apia': true };
      assert.equal(core.isPastCalendarCell('2026-03-07', 23 * 60), past[process.env.TZ], 'calendar-cell expiration remains a real local instant');
      const { getCancellationEligibility } = await import('../js/domain/booking-policy.mjs');
      const cutoff = { UTC: '2026-03-07T10:00:00.000Z', 'America/Phoenix': '2026-03-07T17:00:00.000Z', 'America/New_York': '2026-03-07T14:00:00.000Z', 'Asia/Shanghai': '2026-03-07T02:00:00.000Z', 'Pacific/Auckland': '2026-03-06T21:00:00.000Z', 'Pacific/Apia': '2026-03-06T21:00:00.000Z' }[process.env.TZ];
      const booking = { id: 'fixed-booking', coachId: 'maya', date: '2026-03-08', start: '10:00', end: '10:45', booked: true, status: 'Booked', lessonPrice: 199, unknown: { retained: true } };
      const immutable = JSON.stringify(booking);
      const eligibility = getCancellationEligibility(booking, new NativeDate(cutoff));
      assert.equal(eligibility.allowed, true); assert.equal(eligibility.cutoff.toISOString(), cutoff);
      assert.equal(getCancellationEligibility(booking, new NativeDate(new NativeDate(cutoff).getTime() + 1000)).allowed, false);
      assert.equal(JSON.stringify(booking), immutable, 'date helpers never alter booking time/price/unknown fields');
      const lesson = { id: 'lesson-stable', name: 'private', duration: 45, price: 80 };
      const created = core.createSlotsFromRange('maya', '2035-01-01', 547, 637, lesson, 'Zoom', 'note', true, [{ ...booking, date: '2035-01-01', start: '09:07', end: '09:52' }]);
      assert.equal(created.length, 1); assert.equal(created[0].start, '09:52'); assert.equal(created[0].end, '10:37');
      assert.equal(created[0].lessonId, lesson.id); assert.equal(created[0].lessonPrice, 80); assert.equal(created[0].date, '2035-01-01');
      const { weekdayOf, dateForWeekday } = await import('../js/domain/availability-timetable.mjs');
      assert.equal(weekdayOf('2011-12-30'), 4); assert.equal(dateForWeekday('2026-03-08', 0), '2026-03-09');
      const { createDatePickerModel } = await import('../js/ui/date-picker-model.js');
      const model = createDatePickerModel({ getValue: () => '2035-01-14', getMin: () => '2035-01-01', getMax: () => '2035-03-31' });
      model.open();
      const grid = model.snapshot();
      assert.equal(grid.days.length, 42); assert.equal(new Set(grid.days.map(day => day.date)).size, 42);
      assert.equal(grid.days[0].date, '2035-01-01'); assert.equal(grid.days.at(-1).date, '2035-02-11');
      model.moveKey('ArrowRight', '2035-01-14'); assert.equal(model.active, '2035-01-15');
      model.moveKey('ArrowDown', model.active); assert.equal(model.active, '2035-01-22');
      model.moveKey('End', model.active); assert.equal(model.active, '2035-01-28');
      model.moveKey('PageDown', model.active); assert.equal(model.active, '2035-02-28');
      assert.equal(model.select('2034-12-31'), false);
      const leapModel = createDatePickerModel({ getValue: () => '2032-01-31' });
      leapModel.open(); leapModel.moveKey('PageDown', '2032-01-31');
      assert.equal(leapModel.active, '2032-02-29');
    }
    console.log(JSON.stringify({ zone: process.env.TZ, mode: childMode, ok: true }));
  } finally {
    globalThis.Date = NativeDate;
  }
}
