import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/coach-entry.js';
    export { initializeCoachApp } from './js/coach/app.js';
    export { fixture, readScheduleState, getSchedulingConfig, publishAvailabilityDraft } from './js/core/state.js';
    export { renderCoachPage } from './js/coach/render.js';
    export { showCalendarFeedback, clearCalendarFeedback } from './js/coach/availability/status.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'headerTest',
})).outputFiles[0].text;
const errors = [], scrolls = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://header.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ['2035-01-01T06:00:00-07:00'])); }
      static now() { return new NativeDate('2035-01-01T06:00:00-07:00').getTime(); }
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = function () { scrolls.push(this.id); };
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.confirm = () => true;
  },
});
try {
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w); w.eval(source); await w.headerTest.ready;
  const api = w.headerTest;
  api.fixture.installRequests([]);
  api.fixture.installDraftSlots([{ id: 'source', coachId: 'maya', date: '2035-01-02', start: '14:07', end: '15:13', location: 'Zoom', note: '保留备注', booked: false }]);
  assert.equal(api.publishAvailabilityDraft().ok, true);
  d.querySelector('[data-coach-panel="availabilityPanel"]').click(); api.renderCoachPage();
  const ids = [...d.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const trigger of d.querySelectorAll('[aria-controls]')) {
    for (const id of trigger.getAttribute('aria-controls').split(/\s+/)) assert(d.getElementById(id), `${trigger.id}: ${id} remains connected`);
  }
  const button = d.getElementById('openCoachScheduler'), settings = d.getElementById('coachSchedulerPanel');
  assert.equal(button.closest('.method-panel'), null, 'Shared entry is available in either view');
  assert.equal(settings.closest('.method-panel'), null, 'Settings cannot be hidden by the other view');
  const before = () => JSON.stringify({ slots: api.readScheduleState().slots, planning: api.readScheduleState().scheduling, published: api.readScheduleState().publishedSlots, storage: { ...w.localStorage } });
  const initial = before();
  const scope = ['coachPlannerScope', 'coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value);
  for (const view of ['calendarPanel', 'dropdownPanel']) {
    d.querySelector(`[data-method="${view}"]`).click(); settings.open = false;
    const count = scrolls.length; button.click();
    assert.equal(settings.open, true);
    assert.equal(settings.closest('[hidden], .is-hidden'), null);
    assert.equal(scrolls.length, count + 1, 'One click triggers one existing open/scroll action');
    assert.equal(scrolls.at(-1), settings.id);
    assert.equal(settings.querySelectorAll('[data-optimize-scope]').length, 3);
    assert(settings.querySelector('[data-config="onlinePreparationMinutes"]'));
    assert(settings.querySelector('[data-config="sameRinkGap"]'));
    assert(settings.querySelector('[data-travel-details]'));
    assert.equal(settings.querySelectorAll('[data-lunch="mode"]').length, 3);
  }
  assert.equal(before(), initial, 'Opening shared settings and switching views do not change data or storage');
  assert.deepEqual(['coachPlannerScope', 'coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value), scope);
  const range = d.getElementById('coachEditingRangeTrigger'); range.click();
  assert.equal(d.getElementById('coachBaseAvailabilitySettings').hidden, false);
  assert.equal(d.activeElement.id, 'coachPlannerScope');
  d.getElementById('closeCoachEditingRange').click();
  assert.equal(range.getAttribute('aria-expanded'), 'false');
  d.querySelector('[data-method="calendarPanel"]').click();
  const hint = d.getElementById('calendarPaintHint'), selection = d.getElementById('coachOpenSelectionStatus');
  assert(hint.hidden && !hint.textContent && selection.hidden && !selection.textContent, 'Empty tool/selection states leave no permanent explanations');
  const zoom = () => d.querySelector('#calendarRinkOptions [data-rink="Zoom"]');
  zoom().click(); assert(!hint.hidden && hint.textContent.includes('Zoom') && hint.textContent.includes('已有预约不变'));
  d.querySelector('#calendarRinkOptions [data-rink=""]').click(); assert(hint.hidden && !hint.textContent);
  const block = [...d.querySelectorAll('#dragCalendar .calendar-open-block')].find(node => node.getAttribute('aria-label').includes('14:07'));
  assert(block); block.click();
  assert(!selection.hidden && selection.textContent.includes('14:07–15:13'));
  const calendar = d.getElementById('dragCalendar');
  calendar.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }));
  assert(selection.textContent.includes('已复制选区') && !selection.hidden);
  d.querySelector('#dragCalendar .calendar-cell[data-day-index="2"][data-minutes="900"]').click();
  assert(selection.textContent.includes('粘贴目标：2035-01-03 15:00'));
  assert.equal(selection.getAttribute('aria-live'), 'polite');
  api.showCalendarFeedback('保护冲突：已有预约保持不变。', true);
  assert.equal(d.getElementById('coachOpenOperationMessage').hidden, false);
  assert.equal(d.getElementById('coachOpenOperationMessage').dataset.tone, 'error');
  assert.equal(before(), initial, 'Selection/copy/target and feedback stay read-only');
  api.clearCalendarFeedback();
  const owner = api.initializeCoachApp(); owner.destroy(); api.initializeCoachApp();
  const count = scrolls.length; button.click(); assert.equal(scrolls.length, count + 1, 'Reinit has one shared-entry binding');
  assert.equal(before(), initial);
  assert.deepEqual(errors, []);
  console.log('Calendar header PASS: shared settings in both views, single binding/reinit, settings/scope retained, empty statuses hidden and actual selection/clipboard/target/protection feedback visible, no business/storage writes.');
} finally { dom.window.close(); }
