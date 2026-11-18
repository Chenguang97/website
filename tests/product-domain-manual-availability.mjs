import assert from 'node:assert/strict';
import { setup, config, open, date, now } from './product-domain-support/fixture.mjs';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { datesInRange, dayOf } from '../js/domain/calendar-date.mjs';
import { configFor } from '../server/product/schedule-authority.mjs';
import { signature } from '../server/product/business-values.mjs';

const error = (fn, code) => assert.throws(fn, value => value.code === code, code);
function manualRules(fields = {}) {
  const value = config();
  delete value.workHoursSource;
  value.enabled = false;
  value.locations.forEach(location => { location.included = false; location.windows = []; });
  return { ...value, ...fields };
}
for (const saved of [undefined, createSchedulingConfig(['A', 'B']), manualRules()]) {
  const scheduling = { configs: saved === undefined ? {} : { coach1: saved } };
  const { store, service, command } = setup({ scheduling });
  const before = store.readWorkspace();
  const effective = configFor(before.data, 'coach1');
  assert.equal(effective.enabled, false);
  assert.equal(effective.workHoursSource, undefined, 'Do not persist an effective validation-source change');
  const boot = service.bootstrap(store.findUserById('s1'), now);
  assert(boot.data.availability.some(row => row.coachId === 'coach1' && row.start === '09:00'));
  assert.equal(signature(store.readWorkspace()), signature(before), 'GET/config validation never writes defaults');
  const booked = command('s1', 'book', { slotId: 'open1', lessonId: 'l30' });
  const data = store.readWorkspace().data;
  assert.equal(data.slots.find(row => row.id === booked.result.bookingId).lessonPrice, 60);
  assert.deepEqual(data.scheduling.configs, before.data.scheduling.configs, 'Booking does not turn on or rewrite scheduling');
  error(() => command('s1', 'book', { slotId: 'open2', lessonId: 'l30' }), 'student-conflict');
}
{
  const weekend = datesInRange('2035-01-02', '2035-01-09').find(value => dayOf(value) >= 5);
  const { command } = setup({ scheduling: { configs: {} }, slots: [open('weekend', '19:00', '19:30', 'A', 'coach1', weekend)] });
  command('s1', 'book', { slotId: 'weekend', lessonId: 'l30' });
}
{
  const { command } = setup({ scheduling: { configs: {} }, slots: [open('a', '09:00', '09:15'), open('b', '09:20', '09:40')] });
  assert.throws(() => command('s1', 'book', { slotId: 'a', lessonId: 'l30' }), value => value.status === 409, 'Cannot bridge absent supply');
}
for (const rules of [createSchedulingConfig(['A', 'B']), manualRules()]) {
  rules.enabled = true;
  const { command } = setup({ scheduling: { configs: { coach1: rules } } });
  error(() => command('s1', 'book', { slotId: 'open1', lessonId: 'l30' }), 'config');
}
for (const invalid of [-1, 0.5, 'bad', null, false]) {
  const { command } = setup({ scheduling: { configs: { coach1: manualRules({ onlinePreparationMinutes: invalid }) } } });
  error(() => command('s1', 'book', { slotId: 'open1', lessonId: 'l30' }), 'config');
}
for (const key of ['sameRinkGap', 'travelBuffer']) for (const invalid of [-1, 0.5, 'bad']) {
  const { command } = setup({ scheduling: { configs: { coach1: manualRules({ [key]: invalid }) } } });
  error(() => command('s1', 'book', { slotId: 'open1', lessonId: 'l30' }), 'config');
}
for (const [fields, code] of [
  [{ lunch: { mode: 'fixed', start: '09:00', end: '09:30', duration: 30 } }, 'lunch'],
  [{ rests: [{ days: [0,1,2,3,4,5,6], start: '09:00', end: '09:30' }] }, 'other-rest'],
]) {
  const { command } = setup({ scheduling: { configs: { coach1: manualRules(fields) } } });
  error(() => command('s1', 'book', { slotId: 'open1', lessonId: 'l30' }), code);
}
{
  const { command } = setup({ scheduling: { configs: {} }, rinkPermissions: [] });
  error(() => command('s1', 'book', { slotId: 'open1', lessonId: 'l30' }), 'rink-permission');
}
{
  const { command } = setup({ scheduling: { configs: {} }, slots: [open('soon', '09:00', '09:30', 'A', 'coach1', '2035-01-01')] });
  error(() => command('s1', 'book', { slotId: 'soon', lessonId: 'l30' }), 'booking-lead');
}
const fixed = (id, start, end, location) => ({ id, coachId: 'coach1', date, start, end, location, booked: true, status: 'Booked', studentUserId: 's2', lessonPrice: 127, unknown: { keep: [1] } });
for (const [minutes, prep, expected] of [[undefined, 0, 'route-missing'], [30, 10, 'route-insufficient'], [30, 0, null]]) {
  const rules = manualRules({ onlinePreparationMinutes: prep });
  if (minutes) rules.travelRules = [{ from: 'A', to: 'B', days: [0,1,2,3,4,5,6], start: '00:00', end: '24:00', minutes }];
  const anchors = [fixed('before', '09:00', '09:30', 'A'), fixed('after', '10:40', '11:10', 'B')];
  const { command, store } = setup({ scheduling: { configs: { coach1: rules } }, slots: [...anchors, open('online', '10:00', '10:30', 'Zoom')] });
  if (expected) error(() => command('s1', 'book', { slotId: 'online', lessonId: 'l30' }), expected);
  else {
    command('s1', 'book', { slotId: 'online', lessonId: 'l30' });
    for (const row of anchors) assert.deepEqual(store.readWorkspace().data.slots.find(value => value.id === row.id), row);
    assert(store.readWorkspace().data.scheduling.blocks.some(row => row.kind === 'commute' && row.from === 'A' && row.to === 'B'));
  }
}
{
  const { command } = setup({ scheduling: { configs: { coach1: manualRules({ onlinePreparationMinutes: 10 }) } }, slots: [open('online', '10:00', '10:30', 'Zoom')] });
  error(() => command('s1', 'book', { slotId: 'online', lessonId: 'l30' }), 'online-preparation');
}
{
  const rules = manualRules({ lunch: { mode: 'fixed', start: '10:00', end: '10:30', duration: 30 }, travelRules: [{ from: 'A', to: 'B', days: [0,1,2,3,4,5,6], start: '00:00', end: '24:00', minutes: 30 }] });
  const { command, store } = setup({ scheduling: { configs: { coach1: rules } }, slots: [fixed('before', '09:00', '10:00', 'A'), open('later', '11:00', '11:30', 'B')] });
  command('s1', 'book', { slotId: 'later', lessonId: 'l30' });
  assert.equal(store.readWorkspace().data.scheduling.blocks.find(row => row.kind === 'commute').start, '10:30');
  assert.deepEqual(store.readWorkspace().data.scheduling.configs.coach1, rules);
}
console.log('Manual availability PASS: absent/default/disabled supply without auto enable or config writes, active-invalid rejection, policies/permission/lead/coverage and continuous travel/Zoom prep/lunch remain authoritative.');
