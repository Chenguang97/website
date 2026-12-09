import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM } from 'jsdom';
import { travelPresetsFor, withTravelPresets } from '../js/core/rink-catalog.js';
import { travelDirectionRows, setDirectionTravelMinutes, scheduleTravelLocations } from '../js/domain/travel-settings.mjs';
import { createSchedulingConfig, normalizeSchedulingConfig, schedulingConfigFingerprint } from "../js/domain/scheduling-config.mjs";
import { getTravelRequirement } from "../js/domain/scheduling-travel.mjs";
import { checkScheduledBooking } from "../js/domain/booking-feasibility.mjs";
import { generateDaySchedule } from "../js/domain/automatic-scheduling.mjs";
import { minuteOf } from "../js/domain/calendar-primitives.mjs";

const names = ['Polar Ice Rink', 'Arcadia Ice Arena', 'Oceanside Ice Arena'], monday = '2026-11-16';
let config = createSchedulingConfig(names);
config.enabled = true; config.travelRules = travelPresetsFor(names); config.travelBuffer = 90;
for (const location of config.locations) location.windows = [{ days: [0, 1, 2, 3, 4], start: '06:00', end: '17:30' }];
assert.equal(config.sameRinkGap, 0);
assert.equal(config.travelRules.length, 6);
for (const rule of config.travelRules) for (const date of [monday, '2026-11-21', '2026-11-22']) for (const departure of [0, 419, 420, 539, 540, 960, 1140, 1439]) {
  const result = getTravelRequirement(config, rule.from, rule.to, date, departure);
  assert.equal(result.minutes, 30, 'System totals must apply all week and never add the map buffer twice.');
  assert.equal(result.source, 'platform-preset');
}
assert.equal(travelPresetsFor([...names, 'New rink']).length, 12, 'New served routes receive a system fallback, without coach configuration.');
assert.equal(getTravelRequirement(config, names[0], names[0], monday, 420).minutes, 0);
const adjusted = setDirectionTravelMinutes(config, names[0], names[1], 35);
assert.equal(getTravelRequirement(adjusted, names[0], names[1], monday, 420).minutes, 35);
assert.equal(getTravelRequirement(adjusted, names[1], names[0], monday, 420).minutes, 30);
assert.equal(getTravelRequirement(setDirectionTravelMinutes(adjusted, names[0], names[1]), names[0], names[1], monday, 420).minutes, 30);
const first = { id: 'before', coachId: 'maya', date: monday, start: '09:00', end: '09:30', location: names[0], booked: true };
const candidate = { id: 'after', coachId: 'maya', date: monday, start: '10:00', end: '10:30', location: names[1], booked: true };
assert.equal(checkScheduledBooking({ candidate: { ...candidate, start: '09:59' }, bookings: [first], config }).allowed, false);
assert.equal(checkScheduledBooking({ candidate, bookings: [first], config }).allowed, true);
const plan = generateDaySchedule({ date: monday, coachId: 'maya', config, bookings: [first, candidate], durations: [30] });
assert.notEqual(plan.feasible, false);
assert(plan.blocks.some((block) => block.kind === 'commute' && block.from === names[0] && block.to === names[1] && block.start === '09:30' && block.end === '10:00'), 'The preset must reserve a concrete 30-minute trip in the generated calendar.');
assert(plan.blocks.filter((block) => block.kind === 'commute').every((block) => minuteOf(block.end) - minuteOf(block.start) === 30));
const withOverride = setDirectionTravelMinutes(config, names[0], names[1], 35);
withOverride.locations[0].windows = [{ days: [0], start: '06:00', end: '10:00' }];
withOverride.locations[1].windows = [{ days: [0], start: '10:00', end: '17:30' }];
withOverride.locations[2].included = false;
const overridePlan = generateDaySchedule({ date: monday, coachId: 'maya', config: withOverride, bookings: [first], durations: [30] });
assert(overridePlan.blocks.some((block) => block.kind === 'commute' && block.from === names[0] && block.to === names[1] && minuteOf(block.end) - minuteOf(block.start) === 35), 'A personal direction total must control the generated travel block without adding the hidden buffer.');

assert.deepEqual(scheduleTravelLocations([{ location: names[0] }, { location: 'Zoom' }, { location: names[1] }, { location: names[0] }], names), names.slice(0, 2));
assert.deepEqual(scheduleTravelLocations([{ location: 'Any served rink' }, { location: 'Old booked rink' }], names), [...names, 'Old booked rink']);
assert.equal(travelDirectionRows(config, names.slice(0, 2)).length, 2, 'Directions are independent and restricted to current schedule endpoints.');

const extended = withTravelPresets(config, ['Former booked rink']);
assert.equal(getTravelRequirement(extended, names[0], 'Former booked rink', monday, 600).minutes, 30);
assert.equal(schedulingConfigFingerprint(extended), schedulingConfigFingerprint(withTravelPresets(normalizeSchedulingConfig(extended, names))), 'Added calendar and booking endpoints must survive configuration normalization without invalidating Save.');
assert.deepEqual(extended.locations.map((place) => place.name), names, 'Supplementing route endpoints must not expand profile candidates for unrestricted availability.');

const bundled = await build({ stdin: { contents: `
  export { fixture, getSchedulingConfig, setSchedulingConfig, publishAvailabilityDraft } from './js/core/state.js';
  export { getOptimizationScope } from './js/coach/availability/planner-state.js';
  export { resetSchedulingSettingsEditor } from './js/coach/availability/planner-render.js';
  export { readSchedulingSettings } from './js/coach/availability/planner-input.js';
`, resolveDir: path.resolve('.') }, bundle: true, format: 'iife', globalName: 'travelTest', write: false });
function page(storage) {
  const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8'), { url: 'http://demo.local/coach/', runScripts: 'outside-only' });
  if (storage) for (const [key, value] of storage) dom.window.localStorage.setItem(key, value);
  dom.window.eval(bundled.outputFiles[0].text); return dom;
}
const dom = page();
try {
  const api = dom.window.travelTest, root = dom.window.document;
  const scopeDate = api.getOptimizationScope().start;
  api.fixture.installDraftSlots(names.map((location, index) => ({ id: 'route-' + index, coachId: 'maya', date: scopeDate, start: String(9 + index).padStart(2, '0') + ':00', end: String(10 + index).padStart(2, '0') + ':00', location, booked: false })));
  const published = JSON.stringify(api.fixture.inspect().publishedScheduling);
  let initial = JSON.parse(JSON.stringify(api.getSchedulingConfig()));
  assert.equal(initial.travelRules.length, 6);
  initial.locations[0].address = 'Retain legacy system address'; initial.travelBuffer = 17;
  const legacy = { id: 'legacy-peak', source: 'coach', from: names[0], to: names[1], minutes: 42, days: [0, 1, 2, 3, 4], start: '07:00', end: '09:00' };
  initial.travelRules.push(legacy);
  api.setSchedulingConfig('maya', initial); api.resetSchedulingSettingsEditor();
  assert(!root.querySelector('[data-travel-details]').open);
  assert.equal(root.querySelectorAll('[data-travel-direction]').length, 6);
  assert(!root.querySelector('[data-travel-rule], [data-field="mapDate"], [data-field="address"], [data-config="travelBuffer"], [data-route-service-status], [data-planner-action="estimate"]'));
  assert.equal(root.querySelector('.planner-travel-estimate-note').textContent, '通勤为演示估算，非地图结果；已含缓冲，请核对。');
  let read = api.readSchedulingSettings();
  assert.equal(read.travelBuffer, 17); assert.equal(read.locations[0].address, initial.locations[0].address);
  assert.equal(JSON.stringify(read.travelRules.slice().sort((a, b) => a.id.localeCompare(b.id))), JSON.stringify(initial.travelRules.slice().sort((a, b) => a.id.localeCompare(b.id))), 'Untouched compact controls must preserve every legacy time-specific rule.');
  const row = (from, to) => [...root.querySelectorAll('[data-travel-direction]')].find((node) => node.dataset.from === from && node.dataset.to === to);
  assert.equal(travelDirectionRows(read).find((item) => item.from === names[0] && item.to === names[1]).minutes, null);
  row(names[0], names[1]).querySelector('input').value = '36';
  read = api.readSchedulingSettings(); api.setSchedulingConfig('maya', read);
  assert.equal(getTravelRequirement(read, names[0], names[1], monday, 420).minutes, 36);
  assert.equal(getTravelRequirement(read, names[0], names[1], monday, 960).minutes, 36);
  assert.equal(getTravelRequirement(read, names[1], names[0], monday, 960).minutes, 30);
  assert.equal(JSON.stringify(api.fixture.inspect().publishedScheduling), published, 'Reading and editing never publish settings.');
  assert.equal(api.publishAvailabilityDraft().ok, true);
  const reloaded = page(Object.entries(dom.window.localStorage));
  try {
    const otherApi = reloaded.window.travelTest, restored = otherApi.getSchedulingConfig();
    assert.equal(getTravelRequirement(restored, names[0], names[1], monday, 420).minutes, 36);
    // A partial saved rule must retain its intent and receive defaults elsewhere.
    otherApi.setSchedulingConfig('maya', { ...restored, travelRules: [legacy, { ...restored.travelRules.find((rule) => rule.source === 'platform-preset'), minutes: 95 }] });
    const partial = otherApi.getSchedulingConfig();
    assert.equal(getTravelRequirement(partial, names[0], names[1], monday, 420).minutes, 42);
    assert.equal(getTravelRequirement(partial, names[0], names[1], monday, 960).minutes, 30);
    assert.equal(partial.travelRules.filter((rule) => rule.source === 'platform-preset').length, 6);
  } finally { reloaded.window.close(); }
} finally { dom.window.close(); }
console.log('Compact commute settings passed (system defaults, direction overrides, actual travel blocks, single buffer, legacy preservation, draft/save/reload).');
