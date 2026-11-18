import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

// Exercise the real coach entry. Bridges exist only in this test bundle.
const script = (await build({
  stdin: { contents: `
    import { ready as productEntryReady } from './js/coach-entry.js'; window.productEntryReady = productEntryReady;
    import { resolveWorkTimeTarget } from './js/coach/availability/work-time-model.js';
    import { openWorkTimeEditor as openResolvedWorkTimeEditor } from './js/coach/availability/work-time-editor.js';
    import { fixture, getSchedulingConfig } from './js/core/state.js';
    const openWorkTimeEditor = (key, index, deleting, range, day) => openResolvedWorkTimeEditor(resolveWorkTimeTarget(key, index, range, day), deleting);
    window.testTimeControls = { openWorkTimeEditor, fixture, getSchedulingConfig };
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', platform: 'browser',
})).outputFiles[0].text;
const html = fs.readFileSync('coach/index.html', 'utf8')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => errors.push(error.message));
const dom = new JSDOM(html, {
  url: 'https://website.test/coach/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
  beforeParse(window) {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    window.HTMLElement.prototype.showPopover = function () {};
    window.HTMLElement.prototype.hidePopover = function () {};
    window.HTMLElement.prototype.scrollIntoView = () => {};
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () {
      this.open = false; this.dispatchEvent(new window.Event('close'));
    };
  },
});
try {
  const { window } = dom;
  installStaticServiceTransport(window);
  window.eval(script); await window.productEntryReady;
  const { document, testTimeControls: bridge } = window;
  const published = JSON.stringify(bridge.fixture.inspect().publishedSlots);
  const slots = JSON.stringify(bridge.fixture.inspect().slots);
  const saved = JSON.stringify(window.localStorage);
  bridge.openWorkTimeEditor('2099-01-05', undefined, false, { date: '2099-01-05', start: '09:07', end: '10:19', location: 'Zoom' });
  assert.equal(document.getElementById('coachWorkTimeDialog').open, true, 'Native time fields appear in the on-demand editor');
  for (const id of ['coachWorkTimeStart', 'coachWorkTimeEnd', 'coachRequestStart', 'coachRequestEnd']) {
    assert.equal(document.getElementById(id).type, 'time', `${id}: existing real time field remains covered after front-form removal`);
  }
  for (const input of document.querySelectorAll('input[type="time"]')) {
    assert.ok(input.labels.length, `${input.id}: accessible native label`);
    input.focus();
    assert.equal(document.activeElement, input);
    for (const value of ['00:00', '09:07', '12:01', '23:59']) {
      input.value = value;
      assert.equal(input.value, value, `${input.id}: minute value round trip`);
    }
    const key = new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    input.dispatchEvent(key);
    assert.equal(key.defaultPrevented, false, 'native keyboard editing remains available');
    input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(input.value, '23:59', 'click must not rewrite the native value');
    assert.ok(document.querySelector('.time-picker-popover'), 'real coach entry binds the desktop enhancement');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }
  document.getElementById('cancelCoachWorkTime').click();
  // Switch the real mode radios; testing the default `none` is insufficient.
  const settings = document.getElementById('coachSchedulerConfig');
  const modeNames = ['不预留午休', '自动安排午休', '固定午休时间'];
  assert.deepEqual([...settings.querySelectorAll('[data-lunch="mode"]')].map(input => input.nextElementSibling.textContent), modeNames);
  assert.ok(settings.textContent.includes('午休安排') && !settings.textContent.includes('午餐'));
  for (const mode of ['fixed', 'flexible']) {
    settings.querySelector(`[data-lunch="mode"][value="${mode}"]`).click();
    await Promise.resolve(); await Promise.resolve();
    const fields = settings.querySelector('[data-lunch-fields]');
    assert.equal(fields.hidden, false);
    const timeFields = [...fields.querySelectorAll('input[type="time"]')];
    assert.equal(timeFields.length, 2);
    for (const input of timeFields) {
      assert.ok(input.parentElement.classList.contains('time-control'), `${mode}: dynamic enhancement`);
      input.focus(); input.click();
      assert.ok(document.querySelector('.time-picker-popover'));
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      assert.equal(document.activeElement, input);
    }
    const end = timeFields[1]; end.parentElement.querySelector('button').click();
    const panel = document.querySelector('.time-picker-popover');
    panel.querySelectorAll('input')[1].value = '19';
    [...panel.querySelectorAll('button')].find(button => button.textContent === '应用').click();
    assert.equal(end.value, '14:19');
    assert.equal(bridge.getSchedulingConfig().lunch.end, '14:19', `${mode}: application events reach actual config`);
    if (mode === 'fixed') assert.equal(bridge.getSchedulingConfig().lunch.duration, 139);
  }
  settings.querySelector('[data-planner-action="add-rest"]').click();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(settings.querySelectorAll('[data-rest] .time-control').length, 2, 'Other rest time fields enhance after dynamic render');
  settings.querySelector('[data-lunch="mode"][value="none"]').click();
  assert.equal(settings.querySelector('[data-lunch-fields]').hidden, true);
  assert.equal(bridge.getSchedulingConfig().rests.length, 1, 'none does not delete other configured rests');
  // Existing text fallback for the full-day boundary must stay editable, then
  // return to native time on the next ordinary range. Cancelling changes no data.
  const range = { date: '2099-01-05', start: '23:07', end: '24:00', location: 'Zoom' };
  bridge.openWorkTimeEditor(range.date, undefined, false, range);
  const end = document.getElementById('coachWorkTimeEnd');
  assert.equal(end.type, 'text');
  assert.equal(end.value, '24:00');
  end.focus(); end.value = '23:58';
  document.getElementById('cancelCoachWorkTime').click();
  bridge.openWorkTimeEditor(range.date, undefined, false, { ...range, end: '23:59' });
  assert.equal(end.type, 'time');
  assert.equal(end.value, '23:59');
  assert.equal(end.step, '60');
  document.getElementById('cancelCoachWorkTime').click();
  assert.equal(JSON.stringify(bridge.fixture.inspect().publishedSlots), published, 'published bookings unchanged');
  assert.equal(JSON.stringify(bridge.fixture.inspect().slots), slots, 'draft unchanged without confirmation');
  assert.equal(JSON.stringify(window.localStorage), saved, 'input/focus/cancel never persists');
  assert.deepEqual(errors, []);
  console.log('Time controls PASS: actual fixed/flexible/none mode switches and labels, dynamic lunch/other rests apply minutes, native labels/focus/minute values/keyboard/click, 24:00 fallback and cancel preserve drafts, published bookings and storage.');
  console.log('Layout and OS picker interaction require isolated browser verification; jsdom does not render native time segments.');
} finally { dom.window.close(); }
