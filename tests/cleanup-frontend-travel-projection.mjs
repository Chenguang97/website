import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';

const bundle = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { initializeCoachApp } from './js/coach/app.js';
    export { plannerTravelLocations, plannerTravelConfig, plannerTravelRows, readTravelProjectionCount } from './js/coach/availability/planner-travel.js';
    export { travelDirectionRows } from './js/domain/travel-settings.mjs';
    export { getSchedulingConfig, readScheduleState, readAvailabilityChanges } from './js/core/state.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'travelProbe', plugins: [{
    name: 'travel-projection-counter',
    setup(api) {
      api.onLoad({ filter: /[/\\]availability[/\\]planner-travel\.js$/ }, args => ({
        contents: 'let projectionCount = 0; export const readTravelProjectionCount = () => projectionCount;\n'
          + fs.readFileSync(args.path, 'utf8').replace('export function plannerTravelLocations() {', 'export function plannerTravelLocations() { projectionCount++;'),
        loader: 'js',
      }));
    },
  }],
})).outputFiles[0].text;
const page = new JSDOM(fs.readFileSync('coach/index.html', 'utf8'), {
  url: 'https://cleanup.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
  },
});
try {
  const w = page.window; w.eval(bundle);
  const api = w.travelProbe, controller = api.initializeCoachApp();
  const snapshot = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), storage: { ...w.localStorage } });
  const before = snapshot();
  const config = api.getSchedulingConfig();
  const original = JSON.stringify(config);
  const expected = api.travelDirectionRows(api.plannerTravelConfig(config), api.plannerTravelLocations());
  const count = api.readTravelProjectionCount();
  assert.deepEqual(api.plannerTravelRows(config), expected, 'Rows retain presets, directions, values and location order');
  const projections = api.readTravelProjectionCount() - count;
  console.log(`plannerTravelRows: ${projections} location/supply projections`);
  assert.equal(projections, 1, 'A synchronous row projection needs only one location/supply projection');
  assert.equal(JSON.stringify(config), original, 'Readonly owner config is never mutated');
  assert.equal(snapshot(), before, 'Travel projection cannot write draft, history or storage');
  controller.destroy();
  console.log('Frontend travel cleanup PASS: same ordered rows and frozen config, one scope/supply evaluation, no business writes.');
} finally { page.window.close(); }
