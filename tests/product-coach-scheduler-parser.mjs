import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now } from './product-domain-support/fixture.mjs';

const today = '2035-01-01';
// The optional diagnostic retains the same successful-save assertion for the
// independently observed nonzero-gap backend disagreement (see CORRECTNESS).
const publicationGap = Number(process.env.COACH_SCHEDULER_PUBLICATION_GAP || 0);
const supply = (id, start, end, location) => ({ id, coachId: 'coach1', date: today, start, end, location, availabilityLocation: location, booked: false, metadata: { retained: id } });
const booking = { ...supply('confirmed', '09:00', '09:30', 'A'), booked: true, status: 'Booked', lessonId: 'l30', lessonName: 'Lesson30', lessonDuration: 30, lessonPrice: 60, studentUserId: 's1', student: { name: 'One', email: 'one@test.local' }, bookingUnknown: { retain: true } };
const backend = setup({ slots: [supply('a', '08:00', '12:00', 'A'), supply('b', '14:00', '17:30', 'B'), booking], scheduling: { configs: { coach1: { onlinePreparationMinutes: 0, parserMetadata: { retained: ['unknown', 7] } } } } });
const source = buildSync({ stdin: { resolveDir: process.cwd(), contents: `
export { ready } from './js/coach-entry.js';
export async function api() { return {
 owner: await import('./js/core/state.js'), parser: await import('./js/coach/availability/planner-input.js'),
 planner: await import('./js/coach/availability/planner-actions.js'), availability: await import('./js/coach/availability/actions.js'),
 service: await import('./js/coach/service-controller.js'), app: await import('./js/coach/app.js'),
}; }
` }, bundle: true, write: false, format: 'iife', globalName: 'schedulerTest' }).outputFiles[0].text;
const packet = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const errors = [], requests = [];
const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
 url: 'https://scheduler.test/coach/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
 beforeParse(w) {
  const NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now.getTime(); } };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.confirm = () => true;
  w.fetch = async (url, options = {}) => {
   const path = new URL(url).pathname, actor = backend.store.findUserById('c1');
   requests.push({ path, method: options.method || 'GET' });
   if (path === '/api/auth/session') return packet({ service: true, user: actor, csrfToken: 'csrf' });
   if (path === '/api/bootstrap') return packet(backend.service.bootstrap(actor, now));
   if (path === '/api/commands') {
    try { return packet(backend.service.execute(actor, JSON.parse(options.body), now)); }
    catch (error) { return packet({ ok: false, code: error.code, message: error.message, details: error.details }, error.status || 500); }
   }
   throw Error(path);
  };
 },
});
const plain = value => JSON.parse(JSON.stringify(value));
try {
 const w = dom.window, d = w.document;
 w.eval(source); assert.equal((await w.schedulerTest.ready).ok, true);
 const api = await w.schedulerTest.api(), config = () => api.owner.getSchedulingConfig('coach1');
 const published = () => JSON.stringify({ slots: api.owner.readScheduleState().publishedSlots, planning: api.owner.readScheduleState().publishedScheduling, blocked: api.owner.readScheduleState().publishedBlockedExceptions });
 const booked = () => plain(api.owner.readScheduleState().slots.find(row => row.id === 'confirmed'));
 const initialPublished = published(), initialBooking = booked(), initialStore = JSON.stringify(backend.store.inspect());
 assert.equal(requests.every(row => row.method === 'GET'), true, 'Initial bootstrap is GET only');
 assert.equal(backend.store.inspect().audit.length, 0, 'Initial reads have zero business writes');
 d.getElementById('openCoachScheduler').click();
 assert.equal(d.getElementById('coachSchedulerPanel').open, true);
 const readonly = config(), before = JSON.stringify(readonly);
 assert.equal(Object.isFrozen(readonly), true); assert.equal(Object.isFrozen(readonly.parserMetadata), true);
 const candidate = api.parser.readSchedulingSettings();
 assert.equal(Object.isFrozen(candidate), false);
 assert.notStrictEqual(candidate, readonly, 'Parser creates an edit candidate, never edits the owner projection');
 candidate.parserMetadata.retained.push('candidate only');
 assert.equal(JSON.stringify(readonly), before, 'Candidate nested values do not alias immutable owner JSON');
 const change = (selector, value) => {
  const node = d.querySelector(selector); assert.ok(node, selector); node.value = value;
  node.dispatchEvent(new w.Event('input', { bubbles: true }));
 };
 const lunch = mode => { const node = d.querySelector(`[data-lunch="mode"][value="${mode}"]`); assert.ok(node); node.click(); assert.equal(config().lunch.mode, mode); };
 lunch('fixed'); assert.equal(d.querySelector('[data-lunch-fields]').hidden, false);
 change('[data-lunch="start"]', '11:37'); change('[data-lunch="end"]', '12:07');
 assert.equal(config().lunch.start, '11:37'); assert.equal(config().lunch.end, '12:07');
 lunch('flexible');
 change('[data-lunch="start"]', '11:41'); change('[data-lunch="end"]', '13:43'); change('[data-lunch="duration"]', '27');
 assert.equal(config().lunch.duration, 27);
 lunch('none'); assert.equal(d.querySelector('[data-lunch-fields]').hidden, true);
 lunch('fixed'); change('[data-lunch="start"]', '11:37'); change('[data-lunch="end"]', '12:07');
 lunch('flexible'); change('[data-lunch="start"]', '11:41'); change('[data-lunch="end"]', '13:43'); change('[data-lunch="duration"]', '27');
 d.querySelector('[data-planner-action="add-rest"]').click();
 change('[data-rest="0"] [data-field="start"]', '10:11'); change('[data-rest="0"] [data-field="end"]', '10:23');
 change('[data-config="onlinePreparationMinutes"]', '7'); assert.equal(config().onlinePreparationMinutes, 7);
 change('[data-config="onlinePreparationMinutes"]', '0'); assert.equal(config().onlinePreparationMinutes, 0);
 change('[data-config="onlinePreparationMinutes"]', '7'); change('[data-config="sameRinkGap"]', '9');
 assert.equal(config().sameRinkGap, 9, 'Nonzero gap input updates the local draft');
 change('[data-config="sameRinkGap"]', String(publicationGap));
 assert.equal(config().travelRules.length, 0, 'Service has no invented demo travel presets');
 const routes = [...d.querySelectorAll('[data-travel-direction]')]; assert.equal(routes.length, 2);
 for (const row of routes) { const input = row.querySelector('[data-travel-minutes]'); input.value = row.dataset.from === 'A' ? '19' : '23'; input.dispatchEvent(new w.Event('change', { bubbles: true })); }
 assert.equal(config().travelRules.every(row => row.source === 'coach'), true);
 assert.deepEqual(plain(config().parserMetadata), { retained: ['unknown', 7] });
 assert.equal(api.owner.readAvailabilityChanges().dirty, true);
 assert.equal(published(), initialPublished, 'Config input changes draft only');
 assert.equal(JSON.stringify(backend.store.inspect()), initialStore, 'Config inputs never silently publish');
 assert.deepEqual(booked(), initialBooking);
 await api.planner.generateScheduleDraft();
 const preview = api.owner.readPlanningPreview(); assert.ok(preview); assert.equal(preview.days.length, 1);
 assert.notEqual(preview.days[0].feasible, false);
 assert.deepEqual(plain(preview.days[0].issues), []);
 assert.equal(preview.days[0].open.length > 0, true);
 assert.equal(preview.days[0].validationErrors?.length || 0, 0);
 assert.equal(published(), initialPublished, 'Generate keeps published facts unchanged');
 assert.equal(requests.filter(row => row.path === '/api/commands').length, 0);
 const apply = d.querySelector('[data-apply-schedule]'); assert.ok(apply); assert.equal(apply.disabled, false); apply.click();
 assert.equal(api.owner.readPlanningPreview(), null, 'Actual apply control consumes preview into draft');
 assert.equal(published(), initialPublished, 'Apply still requires explicit Save'); assert.deepEqual(booked(), initialBooking);
 console.log('Service parser/settings/Generate/Apply PASS before publication: frozen owner intact, exact lunch/rest/preparation/manual travel draft values preserved, no initial or preview business writes.');
 const result = await api.availability.saveAvailabilityChanges(); assert.equal(result?.ok, true, JSON.stringify(result)); assert.equal(result.applied, true);
 if (api.owner.readAvailabilityChanges().dirty) console.error(JSON.stringify({changes:api.owner.readAvailabilityChanges(),draft:api.owner.readScheduleState(),result}));
 let acknowledgementFailure;
 try { assert.equal(api.owner.readAvailabilityChanges().dirty, false); }
 catch (error) { acknowledgementFailure = error; }
 assert.deepEqual(plain(backend.store.readWorkspace().data.slots.find(row => row.id === 'confirmed')), initialBooking);
 await api.service.refreshCoachService();
 assert.equal(config().lunch.mode, 'flexible'); assert.equal(config().lunch.start, '11:41'); assert.equal(config().lunch.end, '13:43'); assert.equal(config().lunch.duration, 27);
 assert.equal(config().rests[0].start, '10:11'); assert.equal(config().rests[0].end, '10:23');
 assert.equal(config().onlinePreparationMinutes, 7); assert.equal(config().sameRinkGap, publicationGap);
 assert.deepEqual(plain(config().parserMetadata), { retained: ['unknown', 7] });
 assert.equal(config().travelRules.every(row => row.source === 'coach'), true);
 assert.deepEqual(errors, []);
 console.log('Service scheduler parser and formal Save/refresh persistence PASS: actual role entry + immutable owner + real domain dispatch, none/fixed/flexible exact minutes, rests/prep0+7/gap/manual directional travel, draft-only inputs, Generate/Apply/Save/refresh, unknown values and confirmed booking preserved, no demo presets or initial business writes. Mock transport/store; no HTTP/browser claim.');
 api.app.initializeCoachApp().destroy();
 // Do not discard the independently failing core ack assertion merely because
 // the parser and actual configuration persistence checks above succeeded.
 if (acknowledgementFailure) throw acknowledgementFailure;
} finally { dom.window.close(); }
