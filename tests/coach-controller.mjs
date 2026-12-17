import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

const source = (await build({
  stdin: { contents: `
    import './js/coach-entry.js';
    import { initializeCoachApp } from './js/coach/app.js';
    import { renderCoachPage } from './js/coach/render.js';
    import { renderCoachBookingChanges } from './js/coach/bookings/refresh.js';
    import { setCoachHeaderSaveFeedback, renderCoachHeaderSave, setCoachProfileSaving } from './js/coach/header-status.js';
    import { renderAvailabilityStatus } from './js/coach/availability/status.js';
    import { fixture, publishBookingRequests, readScheduleState, readAvailabilityChanges, readPlanningPreview, readProfileState, replaceCoachProfileDraft } from './js/core/state.js';
    window.controllerTest = { setCoachHeaderSaveFeedback, renderCoachHeaderSave, setCoachProfileSaving, initializeCoachApp, renderCoachPage, renderCoachBookingChanges, renderAvailabilityStatus, fixture, publishBookingRequests, readScheduleState, readAvailabilityChanges, readPlanningPreview, readProfileState, replaceCoachProfileDraft };
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', platform: 'browser',
})).outputFiles[0].text;
const errors = [];
const console = new VirtualConsole();
console.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://website.test/coach/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: console,
  beforeParse(w) {
    const resources = { intervals: new Set(), observers: new Set(), media: [] };
    w.testAppResources = resources;
    const interval = w.setInterval.bind(w), clearInterval = w.clearInterval.bind(w);
    w.setInterval = (...args) => { const id = interval(...args); resources.intervals.add(id); return id; };
    w.clearInterval = id => { resources.intervals.delete(id); clearInterval(id); };
    w.ResizeObserver = class {
      observe() { resources.observers.add(this); }
      disconnect() { resources.observers.delete(this); }
    };
    w.matchMedia = () => {
      const listeners = new Set();
      resources.media.push(listeners);
      return { matches: false, addEventListener(type, callback) { listeners.add(callback); }, removeEventListener(type, callback) { listeners.delete(callback); } };
    };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  },
});
try {
  const w = dom.window, d = w.document;
  w.eval(source);
  const api = w.controllerTest;
  const first = api.initializeCoachApp();
  assert.equal(api.initializeCoachApp(), first, 'Repeated initialization returns the actual owner');
  const installedRequests = api.publishBookingRequests([{
    id: 'expired-render-probe', coachId: 'maya', status: 'negotiating', type: 'new-booking',
    student: { name: 'Read-only probe' }, waitingFor: 'coach', createdAt: '2000-01-01T00:00:00Z',
    expiresAt: '2000-01-02T00:00:00Z', events: [],
    proposal: { date: '2099-01-05', start: '10:07', end: '11:13', location: 'Zoom', price: 120 },
  }]);
  assert.equal(installedRequests.ok, true, 'Install a committed request through its actual persistence owner, not a raw unsaved fixture mutation');
  assert(Object.values(w.localStorage).some(value => value.includes('expired-render-probe')), 'Lifecycle probe must exist in the committed request snapshot');
  const snapshot = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), preview: api.readPlanningPreview(), storage: { ...w.localStorage } });
  const profile = api.readProfileState();
  api.replaceCoachProfileDraft('maya', { ...profile.effective, bio: 'Owned unsaved draft' });
  const before = snapshot();
  api.renderCoachPage(); api.renderCoachBookingChanges(); api.renderAvailabilityStatus();
  assert.equal(snapshot(), before, 'Ordinary render cannot expire requests, change draft/history/revision or write storage');
  api.setCoachHeaderSaveFeedback('profile', '保存失败', 'error', 'fixture profile failure');
  assert.equal(d.getElementById('coachSaveError').hidden, false);
  assert.equal(d.getElementById('coachSaveError').textContent, 'fixture profile failure');
  api.setCoachProfileSaving(true); api.renderCoachHeaderSave();
  assert.equal(d.getElementById('saveProfileChanges').disabled, true);
  assert.equal(d.getElementById('coachSaveLabel').textContent, '保存中…');
  api.setCoachProfileSaving(false); api.renderCoachHeaderSave();
  d.getElementById('coachBio').value = 'Native input not yet committed';
  d.getElementById('coachRate').value = '137.07';
  d.querySelector('[data-config="sameRinkGap"]').value = '17';
  const controlsBefore = [d.getElementById('coachPlannerFrom').value, d.getElementById('coachPlannerTo').value];
  d.getElementById('blockDialogDate').value = '2099-03-07';
  d.getElementById('blockDialog').showModal();
  d.getElementById('bookingDetailsDialog').showModal();
  const resources = w.testAppResources;
  assert.equal(resources.intervals.size, 1, 'App owns one greeting timer');
  first.destroy();
  assert.equal(resources.intervals.size, 0);
  assert.equal(d.getElementById('blockDialog').open, false);
  assert.equal(d.getElementById('bookingDetailsDialog').open, false);
  assert.equal(d.getElementById('blockDialogDate').value, '2099-03-07', 'Closing a native resource does not reset its unsubmitted field');
  assert.equal(resources.observers.size, 0);
  assert.equal(resources.media.reduce((sum, listeners) => sum + listeners.size, 0), 0);
  assert.equal(d.querySelectorAll('.coach-tab-liquid, .booking-view-liquid, .booking-period-liquid, .availability-method-liquid').length, 0);
  d.documentElement.dataset.inputModality = 'external-destroyed-state';
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
  assert.equal(d.documentElement.dataset.inputModality, 'external-destroyed-state', 'Destroyed app releases shared input-modality subscription');
  const unload = new w.Event('beforeunload', { cancelable: true }); w.dispatchEvent(unload);
  assert.equal(unload.defaultPrevented, false, 'Destroyed dirty app no longer owns beforeunload');
  const input = d.getElementById('calendarWeekStart');
  const original = input.value;
  const controls = [d.getElementById('coachPlannerFrom').value, d.getElementById('coachPlannerTo').value];
  d.getElementById('nextCalendarWeek').click();
  w.dispatchEvent(new w.Event('focus'));
  assert.equal(input.value, original, 'Destroyed calendar handlers no longer act');
  assert.equal(snapshot(), before, 'Destroyed request lifecycle no longer synchronizes or persists');
  const second = api.initializeCoachApp();
  const afterLifecycle = api.readScheduleState().bookingRequests.find(item => item.id === 'expired-render-probe');
  assert.notEqual(afterLifecycle.status, 'negotiating', 'Explicit init lifecycle still expires requests');
  assert.notEqual(second, first);
  assert.equal(d.getElementById('coachBio').value, 'Native input not yet committed', 'Rebuild does not rerender profile over pending native input');
  assert.equal(d.getElementById('coachRate').value, '137.07');
  assert.equal(d.querySelector('[data-config="sameRinkGap"]').value, '17', 'Rebuild does not recollect or replace pending settings');
  assert.equal(api.readProfileState().effective.bio, 'Owned unsaved draft');
  assert.equal(api.readProfileState().dirty, true);
  assert.equal(resources.intervals.size, 1);
  assert.equal(d.getElementById('coachSaveError').textContent, 'fixture profile failure', 'Rebuild keeps the existing feedback owner');
  const activeUnload = new w.Event('beforeunload', { cancelable: true }); w.dispatchEvent(activeUnload);
  assert.equal(activeUnload.defaultPrevented, true, 'Rebuilt owner still protects unsaved profile data');
  assert.deepEqual([d.getElementById('coachPlannerFrom').value, d.getElementById('coachPlannerTo').value], controlsBefore);
  assert.equal(d.querySelectorAll('.coach-tab-liquid').length, 1);
  assert.equal(d.querySelectorAll('.booking-view-liquid').length, 1);
  assert.equal(d.querySelectorAll('.booking-period-liquid').length, 1);
  assert.equal(d.querySelectorAll('.availability-method-liquid').length, 1);
  first.destroy();
  assert.equal(api.initializeCoachApp(), second, 'An old destroyed handle cannot unown the rebuilt app');
  assert.deepEqual([d.getElementById('coachPlannerFrom').value, d.getElementById('coachPlannerTo').value], controls);
  const dataBeforeWeek = snapshot();
  d.getElementById('nextCalendarWeek').click();
  const expected = new Date(original+'T12:00:00Z'); expected.setUTCDate(expected.getUTCDate()+7);
  assert.equal(input.value, expected.toISOString().slice(0,10), 'Rebuilt click advances once, not twice');
  assert.equal(snapshot(), dataBeforeWeek, 'Navigation does not mutate business data');
  assert.equal(d.getElementById('coachEditingRangeFields').hidden, false, 'Inline range has no independent hidden/open state');
  d.getElementById('coachPlannerFromTrigger').click();
  assert.equal(d.getElementById('coachPlannerFromPopover').hidden, false);
  second.destroy();
  assert.equal(resources.intervals.size, 0);
  assert.equal(d.getElementById('blockDialog').open, false);
  assert.equal(d.getElementById('bookingDetailsDialog').open, false);
  assert.equal(d.getElementById('blockDialogDate').value, '2099-03-07', 'Closing a native resource does not reset its unsubmitted field');
  assert.equal(resources.observers.size, 0);
  assert.equal(resources.media.reduce((sum, listeners) => sum + listeners.size, 0), 0);
  assert.equal(d.getElementById('coachEditingRangeFields').hidden, false);
  assert.equal(d.getElementById('coachPlannerFromPopover').hidden, true, 'Destroy cleans open child controls');
  assert.deepEqual(errors, []);
  process.stdout.write('Coach controller PASS: idempotent owner, render zero business/storage writes, explicit request lifecycle, destroy/reinit once-only callbacks, range input preservation, nested cleanup.\n');
} finally { dom.window.close(); }
