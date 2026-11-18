import { reviewOptimizationInput } from "../js/domain/scheduling-context.mjs";
import { readExpected, withOnlinePreparationDefault } from './fixtures/expected-values.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from "./fixtures/owner-build.mjs";
const root = process.cwd();
const contents = `export * from './js/core/state.js'; export * from './js/core/state.js'; export { getCoachOptimizationInputs } from './js/core/scheduling-rules.js'; export { createSchedulingConfig } from './js/domain/scheduling-config.mjs';`;
const plain = value => JSON.parse(JSON.stringify(value));
const normalize = value => JSON.parse(JSON.stringify(value, (key, item) => ['id', 'slotIds'].includes(key) ? undefined : item));
async function bundle(resolveDir) { return (await build({ stdin: { contents, resolveDir }, bundle: true, write: false, format: 'iife', globalName: 'api' })).outputFiles[0].text; }
function run(code, mode) {
  const values = new Map([['ice-skating-coach-booking-slots-v12', '[]']]); let failure = false, id = 0;
  const Clock = class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-11-17T17:00:00Z'])); } static now() { return new Date('2026-11-17T17:00:00Z').getTime(); } };
  const sandbox = vm.createContext({ Date: Clock, URL, URLSearchParams, console: { warn() {}, error() {} }, crypto: { randomUUID: () => `fixed-${++id}` }, localStorage: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => { if (failure) throw new Error('failed write'); values.set(key, value); }, removeItem: key => values.delete(key),
  } });
  vm.runInContext(code, sandbox); const api = sandbox.api;
  const coachId = 'maya', date = '2035-01-08', location = 'Polar Ice Rink';
  const config = api.createSchedulingConfig([location]); config.enabled = true; config.workHoursSource = 'availability';
  config.lunch = { mode, start: '12:07', end: '13:08', duration: 23 };
  const booking = { id: 'booked', coachId, date, start: '10:00', end: '10:30', location, booked: true, status: 'Booked', lessonPrice: 123, student: { name: 'Ada' }, custom: 'booking metadata' };
  const supply = { id: 'supply', coachId, date, start: '09:07', end: '17:03', location, booked: false };
  api.fixture.installDraftSlots([supply, booking]);
  api.fixture.installDraftPlanning({ ...plain(api.fixture.inspect().scheduling), configs: { maya: config }, templates: [], dateOverrides: [], blocks: [{ id: 'rest', coachId, date, start: '14:03', end: '14:17', kind: 'rest', source: 'manual' }], locks: [], suggestions: [] });
  assert(api.publishAvailabilityDraft().ok);
  const day = reviewOptimizationInput(api.getCoachOptimizationInputs(coachId, [date], api.getSchedulingConfig(coachId))[0]);
  assert.notEqual(day.feasible, false);
  const published = plain(api.fixture.inspect().publishedSlots);
  api.applyAvailabilityOptimization(coachId, config, [day], { mode: 'dates', start: date, end: date });
  assert.deepEqual(plain(api.fixture.inspect().publishedSlots), published);
  assert.deepEqual(plain(api.fixture.inspect().slots.find(item => item.id === 'booked')), booking);
  const applied = normalize({ slots: api.fixture.inspect().slots, planning: api.fixture.inspect().scheduling });
  const before = JSON.stringify(api.fixture.inspect()); failure = true; assert.equal(api.publishAvailabilityDraft().ok, false); assert.equal(JSON.stringify(api.fixture.inspect()), before);
  failure = false; assert(api.publishAvailabilityDraft().ok);
  return { day: normalize(day), applied, published: normalize({ slots: api.fixture.inspect().publishedSlots, planning: api.fixture.inspect().publishedScheduling }), envelope: normalize(JSON.parse(values.get('ice-skating-coach-booking-slots-v12'))) };
}
const current = await bundle(root);
const expected = withOnlinePreparationDefault(readExpected(new URL('./fixtures/availability-application-expected.json', import.meta.url)));
for (const [index, mode] of ['none', 'fixed', 'flexible'].entries()) {
  assert.deepEqual(run(current, mode), expected[index], `${mode}: application lifecycle and v2 storage match frozen expectations`);
}
console.log('Application frozen expectations PASS: none/fixed/flexible generate/apply/failure/retry/v2 storage, booking and manual rest unchanged.');
