import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from 'esbuild';
import { setup, open, profile, date, now } from './product-domain-support/fixture.mjs';

// Real B domain handlers + C client/owner, with an injected in-process fetch.
// This is jsdom/mock transport, not HTTP/cookie/browser verification.
const fixture = setup({ coachProfiles: { coach1: profile('<img id="external-name" src=x>'), coach2: profile('Other Coach') }, slots: [open('minute-source', '09:05', '17:00')] });
const { store, service } = fixture;
let holdBootstrap = false, releaseBootstrap, holdAvailability = false, releaseAvailability;
const actor = store.findUserById('s1'), transportNow = now;
const commands = [], queries = [];
function response(status, data) { return { status, ok: status >= 200 && status < 300, headers: { get: name => name === 'content-type' ? 'application/json' : name === 'x-product-service' ? '1' : null }, text: async () => JSON.stringify(data) }; }
const fetch = async (url, options = {}) => {
  const parsed = new URL(url), payload = options.body ? JSON.parse(options.body) : {};
  try {
    if (parsed.pathname === '/api/auth/session') return response(200, { service: true, user: actor, csrfToken: 'test-csrf' });
    if (parsed.pathname === '/api/bootstrap') { const packet = service.bootstrap(actor, transportNow); return holdBootstrap ? new Promise(resolve => { releaseBootstrap = () => resolve(response(200, packet)); }) : response(200, packet); }
    if (parsed.pathname === '/api/availability') { queries.push(Object.fromEntries(parsed.searchParams)); const packet = service.availability(actor, Object.fromEntries(parsed.searchParams), transportNow); return holdAvailability ? new Promise(resolve => { releaseAvailability = () => resolve(response(200, packet)); }) : response(200, packet); }
    if (parsed.pathname === '/api/commands') {
      commands.push(payload);
      const result = service.execute(actor, payload, transportNow);
      return response(200, result);
    }
    return response(404, { ok: false, code: 'not-found', message: 'Unknown test endpoint' });
  } catch (error) { if (!error.code) throw error; return response(error.status || 422, { ok: false, code: error.code, message: error.message }); }
};
const bundled = await build({ stdin: { contents: `import { ready } from './js/student-entry.js'; export const boot = ready.then(async started => ({ started, ...await import('./js/student/app.js'), ...await import('./js/student/remote-actions.js'), ...await import('./js/core/state.js'), ...await import('./js/student/render.js'), ...await import('./js/student/filter-controls.js'), ...await import('./js/student/view-state.js') }));`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'studentTest' });
const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error); });
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const dom = new JSDOM(html, { url: 'https://student.test/student/index.html?coach=coach1&access=full', runScripts: 'outside-only', virtualConsole: vc });
const w = dom.window, doc = w.document, NativeDate = w.Date;
w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now.toISOString()])); } static now() { return now.getTime(); } };
w.fetch = fetch; w.confirm = () => true;
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
w.HTMLElement.prototype.scrollIntoView = () => {};
w.localStorage.setItem('ice-skating-coach-booking-slots-v12', 'legacy-data-must-survive');
w.eval(bundled.outputFiles[0].text); const api = await w.studentTest.boot;
assert(api.started.ok, JSON.stringify({ started:api.started, text:doc.querySelector('.service-gate')?.textContent, errors:errors.map(String) }));
const $ = (selector) => { const el = doc.querySelector(selector); assert(el, `Missing ${selector}`); return el; };
const change = (selector, value) => { const el = $(selector); if (el.type === 'checkbox') el.checked = value; else el.value = value; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };

const snapshot = () => JSON.stringify({ draft: api.readDraftStudentFilters(), applied: api.readAppliedStudentFilters(),
  draftCoaches: [...api.readDraftStudentFilters().coaches], appliedCoaches: [...api.readAppliedStudentFilters().coaches],
  draftRinks: [...api.readDraftStudentFilters().rinks], appliedRinks: [...api.readAppliedStudentFilters().rinks],
  date: api.getStudentSelectedDate(), dateDraft: api.getStudentDateDraft(), view: api.getStudentViewMode(),
  business: api.readScheduleState(), owner: api.readServiceOwnerState() });
let writes = 0, requests = 0;
const setItem = w.Storage.prototype.setItem, originalFetch = w.fetch;
w.Storage.prototype.setItem = function (...args) { writes++; return setItem.apply(this, args); };
w.fetch = (...args) => { requests++; return originalFetch(...args); };
const paint = () => { for (let i = 0; i < 3; i++) { api.renderStudentSlots(); api.renderStudentPage(); api.renderStudentFilterControls(); } };
const assertPure = () => {
  const before = snapshot(), traffic = requests, saved = writes;
  const dateInput = $('#studentDateFilter').value;
  paint();
  assert.equal(snapshot(), before, 'Repeated rendering must never submit or normalize owner state.');
  assert.equal($('#studentDateFilter').value, dateInput, 'Paint cannot reset the editable date.');
  assert.equal(requests, traffic, 'All fetch endpoints are forbidden during rendering.');
  assert.equal(writes, saved, 'All local storage writes are forbidden during rendering.');
};
change('#studentDateFilter', date); $('[data-action="apply-student-date"]').click();
// Owner snapshots are detached, and raw DOM is never a filter state source.
const detached = api.readAppliedStudentFilters(); detached.coaches.clear(); detached.rinks.clear();
assert(api.readAppliedStudentFilters().coaches.size);
change('input[name="studentCoachFilter"][value="coach2"]', true);
change('#studentDateFilter', '2035-01-09');
const appliedBefore = [...api.readAppliedStudentFilters().coaches];
assertPure();
assert.deepEqual([...api.readAppliedStudentFilters().coaches], appliedBefore);
// Outside click only closes filters/cancels the original date; it never applies.
doc.body.click();
assert.equal(api.getStudentDateDraft(), date);
assert.deepEqual([...api.readAppliedStudentFilters().coaches], appliedBefore);
assert.deepEqual([...api.readDraftStudentFilters().coaches], ['coach1', 'coach2']);
change('#studentDateFilter', '2035-01-09');
$('[data-view-mode="day"]').click();
assert.deepEqual([...api.readAppliedStudentFilters().coaches], ['coach1', 'coach2']);
assert.equal(api.getStudentDateDraft(), date, 'Explicit view refresh consumes filters and cancels pending date.');
// Duration validity changes only on an explicit apply, never on paint.
api.selectStudentLessonDuration('999');
const rawCheckbox = $('input[name="studentCoachFilter"][value="coach1"]'); rawCheckbox.checked = false;
$('#studentLessonDurationFilter').value = '30';
assertPure();
assert.equal(api.getSelectedStudentLessonDuration(), 999);
$('[data-student-filter-panel="coach"]').click();
assert.equal(api.getSelectedStudentLessonDuration(), null);
assert.equal($('#studentLessonDurationFilter').value, 'all');
assert.deepEqual([...$('#studentLessonDurationFilter').options].map(option => option.value), ['all', '30', '45']);
change('#studentLessonDurationFilter', '45');
assert.equal(api.readAppliedStudentFilters().duration, 45);
// A complete projection refresh keeps drafts, selected duration and date input.
change('input[name="studentCoachFilter"][value="coach2"]', false);
change('#studentDateFilter', '2035-01-09');
holdBootstrap = true;
const refreshing = api.studentCommands.refresh();
await new Promise(resolve => setTimeout(resolve, 0));
assert(releaseBootstrap);
const editing = snapshot(); releaseBootstrap(); await refreshing; holdBootstrap = false;
assert.equal(snapshot(), editing, 'Background complete projection must not consume filters/date or normalize duration.');
assert.equal($('#studentDateFilter').value, '2035-01-09');
assertPure();
// Partial availability response uses applied filters and preserves newer input.
holdAvailability = true;
change('#studentDateFilter', '2035-02-12'); $('[data-action="apply-student-date"]').click();
await new Promise(resolve => setTimeout(resolve, 0)); assert(releaseAvailability);
change('input[name="studentCoachFilter"][value="coach2"]', true);
change('#studentDateFilter', '2035-02-13');
const pendingDraft = JSON.stringify(api.readDraftStudentFilters(), (_key, value) => value instanceof w.Set ? [...value] : value);
const pendingApplied = [...api.readAppliedStudentFilters().coaches];
releaseAvailability(); await new Promise(resolve => setTimeout(resolve, 5));
assert.equal(api.getStudentDateDraft(), '2035-02-13');
assert.equal($('#studentDateFilter').value, '2035-02-13');
assert.deepEqual([...api.readAppliedStudentFilters().coaches], pendingApplied);
assert.equal(JSON.stringify(api.readDraftStudentFilters(), (_key, value) => value instanceof w.Set ? [...value] : value), pendingDraft);
assertPure();
// Service remount paints only, even with unapplied filters/date.
const controller = api.initializeStudentApp(); controller.destroy();
const beforeRemount = snapshot(); api.initializeStudentApp();
assert.equal(snapshot(), beforeRemount);
assert.equal($('#studentDateFilter').value, '2035-02-13');
assert.equal(commands.length, 0); assert.equal(writes, 0);
assert.equal(errors.length, 0, errors.map(String).join('\n'));
api.initializeStudentApp().destroy(); w.close();
console.log('Student refresh purity PASS: detached owner reads, repeated paint, DOM tampering, duration normalization, explicit view/Apply/outside events, complete/partial receipts and remount preserve drafts; no render fetch/storage/owner mutations.');
