import { reviewOptimizationInput } from "../js/domain/scheduling-context.mjs";
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from "./fixtures/owner-build.mjs";
const bundle = (await build({ stdin: { contents: `
  export * from './js/core/state.js';
  export { getCoachOptimizationInputs } from './js/core/scheduling-rules.js';
  export { applyAvailabilityOptimization } from './js/core/state.js';
  export { createSchedulingConfig } from './js/domain/scheduling-config.mjs';
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'testApi' })).outputFiles[0].text;
const stored = new Map();
function app() {
  const context = vm.createContext({ console: { warn() {}, error() {} }, URL, URLSearchParams,
    localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) } });
  vm.runInContext(bundle, context);
  return context.testApi;
}
const api = app(), date = '2035-01-08', coachId = 'maya', location = 'Polar Ice Rink';
const plain = value => JSON.parse(JSON.stringify(value));
const config = api.createSchedulingConfig([location]);
config.enabled = true; config.workHoursSource = 'availability'; config.lunch = { mode: 'none' };
config.rests = [{ days: [0], start: '14:03', end: '14:17' }, { days: [0], start: '16:30', end: '16:43' }];
const rest = (id, start, end, source, extra = {}) => ({ id, coachId, date, kind: 'rest', start, end, source, ...extra });
const kept = [rest('manual-rest', '11:07', '11:19', 'manual'), rest('other-rest', '14:03', '14:17', 'rest-rule'), rest('locked-rest', '15:03', '15:13', 'generated', { locked: true }), rest('locked-lunch', '12:40', '12:53', 'lunch', { locked: true })];
const locked = rest('separate-lock', '16:05', '16:17', 'manual', { locked: true });
const blocked = { id: 'unavailable', coachId, date, start: '13:07', end: '13:19' };
const booking = { id: 'booking', coachId, date, start: '10:00', end: '10:30', location, availabilityLocation: location, booked: true, status: 'Booked', student: { name: 'Ada' } };
api.fixture.installDraftSlots([{ id: 'supply', coachId, date, start: '09:00', end: '17:00', location, booked: false }, booking]);
api.fixture.installDraftBlocked([blocked]);
api.fixture.installDraftPlanning({ ...api.fixture.inspect().scheduling, configs: { [coachId]: config }, templates: [], dateOverrides: [], locks: [locked], blocks: [...kept, rest('old-lunch', '12:00', '12:30', 'lunch')], suggestions: [] });
assert.ok(api.publishAvailabilityDraft().ok);
const saved = JSON.stringify(api.fixture.inspect().publishedScheduling), before = JSON.stringify(api.fixture.inspect().scheduling);
const day = reviewOptimizationInput(api.getCoachOptimizationInputs(coachId, [date], api.getSchedulingConfig(coachId))[0]);
assert.notEqual(day.feasible, false);
assert.equal(JSON.stringify(api.fixture.inspect().scheduling), before, 'Generating a preview never mutates planning');
assert.equal(day.blocks.filter(block => block.start === '14:03' && block.end === '14:17').length, 1, 'Retained rest and its matching rule must not generate a second rest');
assert.ok(!day.blocks.some(block => block.source === 'lunch'), 'none adds no lunch');
for (const block of [...kept, locked, blocked, ...config.rests]) {
  assert.ok(!day.open.some(open => open.start < block.end && open.end > block.start), `none cannot generate supply through existing rest ${block.id || block.start}`);
}
assert.ok(day.blocks.some(block => block.start === '16:30' && block.end === '16:43'), 'Other configured rests are generated with exact minutes');
api.applyAvailabilityOptimization(coachId, config, [day], { mode: 'dates', start: date, end: date });
assert.equal(JSON.stringify(api.fixture.inspect().publishedScheduling), saved, 'Apply stays in draft until Save');
for (const block of kept) assert.deepEqual(plain(api.fixture.inspect().scheduling.blocks.find(item => item.id === block.id)), block, 'Existing non-lunch rest is retained verbatim');
assert.deepEqual(plain(api.fixture.inspect().slots.find(item => item.id === booking.id)), booking);
assert.deepEqual(plain(api.fixture.inspect().blockedExceptions), [blocked]);
assert.deepEqual(plain(api.fixture.inspect().scheduling.locks), [locked]);
assert.ok(api.publishAvailabilityDraft().ok);
const reloaded = app();
for (const block of kept) assert.deepEqual(plain(reloaded.readScheduleState().scheduling.blocks.find(item => item.id === block.id)), block);
assert.deepEqual(plain(reloaded.readScheduleState().slots.find(item => item.id === booking.id)), booking);
assert.deepEqual(plain(reloaded.readScheduleState().blockedExceptions), [blocked]);
assert.deepEqual(plain(reloaded.readScheduleState().scheduling.locks), [locked]);
assert.equal(reloaded.getSchedulingConfig(coachId).lunch.mode, 'none');
console.log('Lunch none PASS: actual generate/apply/save/reload retains other rests, locks, blocked exceptions, booking and exact minutes; no new lunch, preview/apply respect publication boundary.');
