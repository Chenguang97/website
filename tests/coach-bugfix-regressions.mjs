import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

// Coach-side regressions found in the 2026-12-17 audit. Local (demo) mode, a
// Pacific evening whose UTC date is already tomorrow.
process.env.TZ = 'America/Los_Angeles';
const fixedNow = '2035-01-01T21:30:00-08:00'; // 2035-01-02T05:30Z

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/coach-entry.js';
    export { fixture, readScheduleState, readAvailabilityHistory, readAvailabilityChanges, publishAvailabilityDraft } from './js/core/state.js';
    export { renderCoachPage } from './js/coach/render.js';
    export { todayIso } from './js/core/utils-data.js';
    export { captureProductClock } from './js/core/product-clock.js';
    export { editCoachCalendarAvailability } from './js/core/availability-operations.js';
    export { getPlanningScope } from './js/coach/availability/planner-state.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'regressionTest',
})).outputFiles[0].text;
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://regression.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixedNow])); }
      static now() { return new NativeDate(fixedNow).getTime(); }
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.confirm = () => true;
  },
});
try {
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w); w.eval(source); await w.regressionTest.ready;
  const api = w.regressionTest;

  // 1. Local mode: "today" and "current minute" come from the same local wall clock.
  assert.equal(api.captureProductClock().today, '2035-01-01', 'local today is the device date, not the UTC date');
  assert.deepEqual([-1, 0, 1].map(offset => api.todayIso(offset)), ['2034-12-31', '2035-01-01', '2035-01-02']);
  const open = { id: 'open', coachId: 'maya', date: '2035-01-02', start: '09:00', end: '12:00', location: 'Zoom', booked: false };
  api.fixture.installDraftSlots([open]);
  api.fixture.installDraftPlanning({ ...api.readScheduleState().scheduling, locks: [], blocks: [], templates: [], dateOverrides: [] });
  assert.equal(api.publishAvailabilityDraft().ok, true);
  api.fixture.clearHistory();
  const tomorrowMorning = api.editCoachCalendarAvailability('maya', { kind: 'draw', scope: { mode: 'dates', start: '2035-01-02', end: '2035-01-02' },
    ranges: [{ date: '2035-01-02', start: '10:00', end: '10:30', location: 'Zoom' }] }, { preflight: true });
  assert.notEqual(tomorrowMorning.reason, 'past', 'tomorrow 10:00 is not "already started" at 21:30 local');
  const earlierToday = api.editCoachCalendarAvailability('maya', { kind: 'draw', scope: { mode: 'dates', start: '2035-01-01', end: '2035-01-01' },
    ranges: [{ date: '2035-01-01', start: '20:00', end: '20:30', location: 'Zoom' }] }, { preflight: true });
  assert.equal(earlierToday.reason, 'past', 'earlier today (local) is past');

  // 2. Editing-range dates: change then change back restores the exact draft.
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  api.renderCoachPage();
  const field = (id, value) => { const node = d.getElementById(id); node.value = value; node.dispatchEvent(new w.Event('change', { bubbles: true })); };
  field('coachPlannerFrom', '2035-01-07'); field('coachPlannerTo', '2035-01-13');
  const state = () => JSON.stringify({ slots: api.readScheduleState().slots, scheduling: api.readScheduleState().scheduling });
  const before = state(), dirtyBefore = api.readAvailabilityChanges().dirty, historyBefore = JSON.stringify(api.readAvailabilityHistory());
  field('coachPlannerFrom', '2035-01-08');
  assert.notEqual(state(), before, 'a real range change is a draft change');
  field('coachPlannerFrom', '2035-01-07');
  assert.equal(state(), before, 'returning to the original range restores slots and weekly templates exactly');
  assert.equal(api.readAvailabilityChanges().dirty, dirtyBefore, 'no phantom unsaved change');
  assert.equal(JSON.stringify(api.readAvailabilityHistory()), historyBefore, 'the round trip leaves no undo entry');
  field('coachPlannerTo', '2035-01-20'); field('coachPlannerFrom', '2035-01-08'); field('coachPlannerTo', '2035-01-13'); field('coachPlannerFrom', '2035-01-07');
  assert.equal(state(), before, 'multi-step round trip also restores');

  // 3. Calendar keyboard/touch: Backspace (Mac "delete") opens the delete confirmation; touch does not start a drag.
  const calendar = d.getElementById('dragCalendar');
  const block = () => [...calendar.querySelectorAll('.calendar-open-block')][0];
  const dialog = d.getElementById('coachCalendarDeleteDialog');
  const message = () => d.getElementById('coachOpenOperationMessage').textContent;
  const press = key => {
    block().click();
    const event = new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    calendar.dispatchEvent(event);
    const outcome = { prevented: event.defaultPrevented, open: dialog.open, message: message() };
    if (dialog.open) d.getElementById('cancelCoachCalendarDelete').click();
    return outcome;
  };
  assert(block(), 'fixture shows an open block');
  const viaDelete = press('Delete'), viaBackspace = press('Backspace');
  assert.equal(viaBackspace.prevented, true, 'Backspace is handled by the calendar');
  assert.deepEqual(viaBackspace, viaDelete, 'Backspace (Mac "delete") runs exactly the Delete command');
  const cell = calendar.querySelector('.calendar-cell');
  const touch = new w.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 });
  Object.defineProperty(touch, 'pointerType', { value: 'touch' });
  cell.dispatchEvent(touch);
  assert.equal(touch.defaultPrevented, false, 'touch pointerdown is left to native scrolling');
  assert.equal(calendar.dataset.openGesture, undefined, 'touch does not begin a drag gesture');

  // 5. A saved-lesson row error stays put on blur (change) and clears on input,
  // so moving focus to 「保存」 does not shift the button away from the click.
  d.querySelector('[data-coach-panel="profilePanel"]').click();
  const skating = d.getElementById('coachAccountSkatingPanel');
  skating.querySelector('[data-section-edit]')?.click();
  const durationInput = d.querySelector('#lessonOptionsList .lesson-option-row .lesson-duration-input');
  durationInput.value = '7';
  durationInput.dispatchEvent(new w.Event('input', { bubbles: true }));
  skating.querySelector('[data-section-save]').click();
  const rowError = () => d.querySelector('#lessonOptionsList .lesson-row-error');
  assert.match(rowError()?.textContent || '', /15 的倍数/, 'invalid duration shows a row error');
  durationInput.value = '45';
  durationInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert(rowError(), 'blur/change alone keeps the row error, so the save button does not move');
  durationInput.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(rowError(), null, 'typing clears the row error');
  assert.equal(durationInput.hasAttribute('aria-invalid'), false);
  assert.equal(durationInput.hasAttribute('aria-describedby'), false, 'no stale link to the removed error');

  assert.deepEqual(errors, []);
  console.log('Coach bugfix regressions PASS: local today/minute share one clock, range round trip restores exactly, Backspace delete, touch scroll not captured, row error clears on input not blur.');
} finally {
  dom.window.close();
}
