import { readExpected, withOnlinePreparationDefault } from './fixtures/expected-values.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from "./fixtures/owner-build.mjs";
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { generateContextScheduleDay, compileSafeContextAvailability, reviewOptimizationInput, safeContextAvailability, checkContextBooking, optimizationContextInput, planContextOpenAvailabilityChange } from '../js/domain/scheduling-context.mjs';

const date = '2026-11-16', coachId = 'maya';
const range = (id, start, end, location = 'A', extra = {}) => ({ id, coachId, date, start, end, location, booked: false, unknown: { preserve: 1 }, ...extra });
const config = createSchedulingConfig(['A', 'B']);
config.enabled = true;
config.workHoursSource = 'availability';
config.travelRules = [{ from: 'A', to: 'B', days: [0], start: '00:00', end: '24:00', minutes: 15 }];
const planning = { locks: [], blocks: [], dateOverrides: [], templates: [], configs: { maya: config } };
const profile = { servedRinks: ['A', 'B'], lessonOptions: [{ duration: 30 }], cancellationLeadMinutes: 120 };
const slots = [range('open', '09:00', '11:00'), range('precise', '13:07', '14:08'), range('booked', '15:00', '15:30', 'B', { booked: true, status: 'Booked', lessonPrice: 100 })];
const blocked = [range('blocked', '10:00', '10:30')];
const context = { slots, planning, blocked, config, profile, today: date, now: new Date('2026-11-16T09:15:01'), calendarStep: 15, fullDayEnd: '24:00', locations: ['A', 'B'] };
const freeze = (value) => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
const before = structuredClone(context);
freeze(context);
const safe = safeContextAvailability(context, [date], coachId);
assert(safe.some((slot) => slot.id === 'precise'), 'Off-grid valid supply keeps its original ID and exact minutes');
assert(!safe.some((slot) => !slot.booked && slot.start < '10:30' && slot.end > '10:00'), 'Explicit blocked context determines safe supply');
assert(safe.some((slot) => slot.booked && slot.lessonPrice === 100));
const candidate = range('candidate', '10:00', '10:30');
assert.equal(checkContextBooking(context, candidate, { requireOpen: true }).allowed, false);
assert.equal(checkContextBooking({ ...context, blocked: [] }, candidate, { requireOpen: true }).allowed, true, 'Contexts are independent of one another');
const now = new Date('2026-11-16T09:15:01');
assert.equal(optimizationContextInput(context, coachId, date, config, now).notBefore, 660, 'An already-started open block remains untouched to its end');
assert.deepEqual(context, before);

// Verify adapters against frozen baseline expectations with
// injected frozen state/profile/clock modules. No UI, storage or application init.
const root = path.resolve(import.meta.dirname, '..');
const expected = withOnlinePreparationDefault(readExpected(new URL('./fixtures/core-contexts-expected.json', import.meta.url)));
let outputIndex = 0;
const fixture = { slots, publishedSlots: [range('saved', '08:00', '10:00')], scheduling: planning, publishedScheduling: planning, blockedExceptions: blocked, publishedBlockedExceptions: [], unsavedAddedSlotIds: [], undoStack: [], pendingDeletedSlots: [] };
const stateSource = `export const state = ${JSON.stringify(fixture)};
state.unsavedAddedSlotIds = new Set(); state.pendingDeletedSlots = new Map();
export const readProfileState = () => ({ saved: (${JSON.stringify(profile)}) });
export const getSchedulingConfig = () => (${JSON.stringify(config)});
export const readScheduleState = () => ({ ...state, coachProfiles: { maya: ${JSON.stringify(profile)} } });
export const readScheduleRevision = () => 0;
export const readSchedulingInputs = (coachId, source, selection) => ({
  slots: source === 'published' ? state.publishedSlots : state.slots,
  blocked: source === 'published' ? state.publishedBlockedExceptions : state.blockedExceptions,
  planning: source === 'published' ? state.publishedScheduling : state.scheduling,
  profile: ${JSON.stringify(profile)}
});
export const readAvailabilityModel = () => ({ base: state.slots.filter(slot => !slot.booked), overlays: [] });`;
const bundle = async (source) => {
  const result = await build({ stdin: { contents: source, resolveDir: path.join(root, 'js/core'), sourcefile: 'scheduling-rules.js' }, bundle: true, write: false, format: 'esm', platform: 'node', banner: { js: `const Date = class extends globalThis.Date { constructor(...args) { super(...(args.length ? args : ['2026-11-16T09:15:01Z'])); } };` }, plugins: [{ name: 'explicit-context-fixtures', setup(plugin) {
    plugin.onResolve({ filter: /^\.\/rink-catalog\.js$/ }, () => ({ path: 'fixture-catalog', namespace: 'fixture' }));
    plugin.onResolve({ filter: /^\.\/demo-data\.js$/ }, () => ({ path: 'fixture-profile', namespace: 'fixture' }));
    plugin.onResolve({ filter: /^\.\/state\.js$/ }, () => ({ path: 'fixture-state', namespace: 'fixture' }));
    plugin.onResolve({ filter: /^\.\/utils-data\.js$/ }, () => ({ path: 'fixture-clock', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({ contents: args.path === 'fixture-state' ? stateSource : args.path === 'fixture-catalog' ? 'export const withTravelPresets = config => config;' : args.path === 'fixture-profile' ? `export const createDefaultProfile = () => (${JSON.stringify(profile)});` : `export const todayIso = () => '${date}';`, loader: 'js' }));
  } }] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
};
const { readFileSync } = await import('node:fs');
const next = await bundle(readFileSync(path.join(root, 'js/core/scheduling-rules.js'), 'utf8'));
// Compare all original frozen output fields through the actual context/batch
// APIs. Removed convenience facades are not reintroduced in production.
function evaluate(name, args) {
  if (name === 'generateCoachScheduleDay') return generateContextScheduleDay(next.captureSchedulingContext(args[0],args[3]),args[0],args[1],args[2],args[4]);
  if (name === 'getSafePublishedAvailability') return compileSafeContextAvailability({ ...next.captureSchedulingContext(args[3],args[4] ? 'draft' : 'published'), slots:args[0],planning:args[1],...(args[4]?{config:args[4]}:{}) },args[2],args[3]).slots;
  if (name === 'getCoachOptimizationInput') return next.getCoachOptimizationInputs(args[0],[args[1]],args[2],args[3])[0];
  if (name === 'reviewCoachScheduleDay') return reviewOptimizationInput(next.getCoachOptimizationInputs(args[0],[args[1]],args[2],args[3])[0]);
  if (name === 'planCoachOpenAvailabilityChange') {const {restoration,...decision}=next[name](...args);assert.deepEqual(restoration,[]);return decision;}
  return next[name](...args);
}
let comparisons = 0;
for (const source of ["draft", "published"]) {
  for (const [name, args] of [
    ['canFitLessonFromSlot', [slots[0], 30, { source }]],
    ['slotOverlapsBlockedException', [candidate, { source }]],
    ['generateCoachScheduleDay', [coachId, date, config, source, false]],
    ['generateCoachScheduleDay', [coachId, date, config, source, true]],
    ['checkCoachScheduledBooking', [candidate, { source, requireOpen: true }]],
    ['checkCoachScheduledBooking', [candidate, { source, requireOpen: false }]],
    ['getCoachWeeklyAvailability', [coachId, date, source]],
    ['getCoachUnderlyingAvailability', [coachId, date, date, source]],
  ]) { assert.deepEqual(evaluate(name,args), expected[outputIndex++], name); comparisons++; }
}
for (const [name, args] of [
  ['getSafePublishedAvailability', [slots, planning, [date], coachId]],
  ['getSafePublishedAvailability', [slots, planning, [date], coachId, config]],
  ['getCoachOptimizationInput', [coachId, date, config, now]],
  ['reviewCoachScheduleDay', [coachId, date, config, now]],
  ['buildBookingScheduleEffects', [coachId, slots, planning, [date]]],
  ['findSlotAt', [coachId, date, 600]],
  ['getAvailabilitySlotsCoveredByLesson', [slots[0], 30]],
  ['planCoachOpenAvailabilityChange', [coachId, [], [range('new', '17:00', '18:00')], { mode: 'dates', start: date, end: date }]],
]) { assert.deepEqual(evaluate(name,args), expected[outputIndex++], name); comparisons++; }
assert(!planContextOpenAvailabilityChange(context, coachId, [], [range('new', '17:00', '18:00')], { mode: 'dates', start: date, end: date }).error);
console.log(`Core contexts passed (explicit sources, blocked isolation, precise supply, fixed clock, ${comparisons} frozen adapter expectations).`);

assert.equal(outputIndex, expected.length);
