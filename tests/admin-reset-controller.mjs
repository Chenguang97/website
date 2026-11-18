import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

const source = (await build({
  stdin: { contents: `
    import { ready } from './js/admin-entry.js';
    window.adminReady = ready;
    import { initializeAdminApp } from './js/admin/app.js';
    import { resetDemoData } from './js/admin/actions.js';
    import { renderAdminDashboard } from './js/admin/render.js';
    import { readScheduleState, readProfileState, receivePublishedSchedule, publishAvailabilityDraft, publishCoachProfileDraft } from './js/core/state.js';
    import { slotsStorageKey, profileStorageKey } from './js/core/config.js';
    window.resetTest = { initializeAdminApp, resetDemoData, renderAdminDashboard, readScheduleState, readProfileState, receivePublishedSchedule, publishAvailabilityDraft, publishCoachProfileDraft, slotsStorageKey, profileStorageKey };
  `, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', platform: 'browser',
})).outputFiles[0].text;
for (const failure of ['profiles', 'schedule', 'none']) {
  const errors = [], attempts = [], failing = new Set();
  const console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('admin/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
    url: 'https://website.test/admin/', runScripts: 'dangerously', virtualConsole: console,
    beforeParse(w) {
      w.confirm = () => { throw new Error('Reset must use the named dialog, not native confirm'); };
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; };
      w.fetch = async () => ({ status: 404, ok: false, headers: { get: () => 'application/json' }, text: async () => '{}' });
      const set = w.Storage.prototype.setItem;
      w.Storage.prototype.setItem = function (key, value) {
        attempts.push(key);
        if (failing.has(key)) throw new Error('fixture persistence unavailable');
        return set.call(this, key, value);
      };
    },
  });
  try {
    const w = dom.window, d = w.document; w.eval(source); await w.adminReady; const api = w.resetTest;
    const slot = { id: 'reset-controller-fixture', coachId: 'maya', date: '2099-01-05', start: '11:07', end: '11:39', location: 'Zoom', booked: true, status: 'Booked', lessonPrice: 87, customFixture: { untouchedUntilExplicitReset: true } };
    api.receivePublishedSchedule({ slots: [slot], scheduling: api.readScheduleState().publishedScheduling, blockedExceptions: [] });
    assert.equal(api.publishAvailabilityDraft().ok, true);
    assert.equal(api.publishCoachProfileDraft('maya', { ...api.readProfileState('maya').saved, name: 'Reset controller fixture' }).ok, true);
    api.renderAdminDashboard();
    const beforeMarkup = d.getElementById('adminBookedCount').textContent;
    const savedSlots = w.localStorage.getItem(api.slotsStorageKey);
    const savedProfiles = w.localStorage.getItem(api.profileStorageKey);
    if (failure !== 'none') failing.add(failure === 'profiles' ? api.profileStorageKey : api.slotsStorageKey);
    const start = attempts.length;
    const result = api.resetDemoData();
    const writes = attempts.slice(start);
    assert.equal(result.ok, failure === 'none');
    assert.equal(result.atomic, false, 'UI exposes actual partial-resource receipt, not a cross-key transaction');
    assert.equal(result.resetApplied, true);
    assert.equal(result.resources.profiles.attempted, true);
    assert.equal(result.resources.schedule.attempted, failure !== 'profiles');
    assert.equal(writes.includes(api.slotsStorageKey), failure !== 'profiles');
    if (failure === 'profiles') {
      assert.equal(result.reason, 'profiles');
      assert.equal(w.localStorage.getItem(api.profileStorageKey), savedProfiles);
      assert.equal(w.localStorage.getItem(api.slotsStorageKey), savedSlots);
    } else if (failure === 'schedule') {
      assert.equal(result.reason, 'schedule');
      assert.notEqual(w.localStorage.getItem(api.profileStorageKey), savedProfiles, 'Successful profile persistence is not rolled back on schedule failure');
      assert.equal(w.localStorage.getItem(api.slotsStorageKey), savedSlots);
    }
    assert.equal(api.readScheduleState().slots.some(item => item.id === slot.id), false, 'Existing reset applies defaults in memory even on partial failure');
    if (failure === 'none') assert.equal(d.getElementById('adminBookedCount').textContent, String(api.readScheduleState().slots.filter(item => item.booked).length));
    else assert.equal(d.getElementById('adminBookedCount').textContent, beforeMarkup, 'Failed reset retains the existing no-success-render UI behavior');
    failing.clear();
    const first = api.initializeAdminApp(); assert.equal(api.initializeAdminApp(), first);
    const callsBefore = attempts.length; d.getElementById('resetDemo').click();
    const dialog = d.getElementById('adminResetDialog');
    assert.equal(dialog.open, true);
    assert(d.getElementById(dialog.getAttribute('aria-labelledby')).textContent.trim(), 'Confirmation has an accessible name');
    assert.equal(attempts.length, callsBefore, 'Opening confirmation must not write');
    d.getElementById('adminResetCancel').click();
    assert.equal(dialog.open, false);
    assert.equal(attempts.length, callsBefore, 'Cancelling must not write');
    d.getElementById('resetDemo').click();
    d.getElementById('adminResetConfirm').click();
    assert.equal(attempts.slice(callsBefore).filter(key => key === api.profileStorageKey).length, 1, 'Repeated init binds one reset handler');
    assert.equal(attempts.slice(callsBefore).filter(key => key === api.slotsStorageKey).length, 1);
    first.destroy(); const afterDestroy = attempts.length; d.getElementById('resetDemo').click(); assert.equal(attempts.length, afterDestroy);
    const second = api.initializeAdminApp(); first.destroy(); assert.equal(api.initializeAdminApp(), second); second.destroy();
    assert.deepEqual(errors, []);
  } finally { dom.window.close(); }
}
process.stdout.write('Admin reset controller PASS: actual named reset receipts, profile-first failure/skip, partial schedule failure, success-only projection, named cancel/confirm safety and single/destroyed/rebuilt reset binding.\n');
