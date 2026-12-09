import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/coach-entry.js';
    export { initializeCoachApp } from './js/coach/app.js';
    export { fixture, readScheduleState, readAvailabilityHistory, getSchedulingConfig, publishAvailabilityDraft } from './js/core/state.js';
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
  // Keep a genuine unsaved dialog edit while browsing independent weeks.
  d.querySelector('[data-method="dropdownPanel"]').click();
  [...d.querySelectorAll('#dropdownOpenSlots [data-planner-action="add-work-range"]')].at(-1).click();
  for (const [id, value] of [['coachWorkTimeStart', '16:07'], ['coachWorkTimeEnd', '17:13'], ['coachWorkTimeLocation', 'Zoom']]) {
    d.getElementById(id).value = value;
    d.getElementById(id).dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  d.getElementById('coachWorkTimeForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(d.getElementById('coachWorkTimeDialog').open, false);
  assert.equal(api.readAvailabilityHistory().canUndo, true);
  assert.equal(d.getElementById('saveProfileChanges').disabled, false);
  const ids = [...d.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const trigger of d.querySelectorAll('[aria-controls]')) {
    for (const id of trigger.getAttribute('aria-controls').split(/\s+/)) assert(d.getElementById(id), `${trigger.id}: ${id} remains connected`);
  }
  const button = d.getElementById('openCoachScheduler'), settings = d.getElementById('coachSchedulerPanel');
  assert.equal(button.closest('.method-panel'), null, 'Shared entry is available in either view');
  assert.equal(settings.closest('.method-panel'), null, 'Settings cannot be hidden by the other view');
  const before = () => JSON.stringify({ slots: api.readScheduleState().slots, planning: api.readScheduleState().scheduling, published: api.readScheduleState().publishedSlots, history: api.readAvailabilityHistory(), saveDisabled: d.getElementById('saveProfileChanges').disabled, storage: { ...w.localStorage } });
  const initial = before();
  const scope = ['coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value);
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
  assert.deepEqual(['coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value), scope);
  const week = d.getElementById('calendarWeekStart');
  const viewed = week.value;
  const trigger = d.getElementById('availabilityWeekTrigger');
  const popup = d.getElementById('availabilityWeekPopover');
  function choose(date) {
    for (const [selector, value] of [['[data-date-year]', date.slice(0, 4)], ['[data-date-month]', String(Number(date.slice(5, 7)) - 1)]]) {
      const menu = popup.querySelector(selector); menu.click();
      assert.equal(menu.getAttribute('role'), 'combobox');
      const list = d.getElementById(menu.getAttribute('aria-controls'));
      assert.equal(list.hidden, false);
      const option = list.querySelector(`[role="option"][data-value="${value}"]`);
      assert.equal(option.getAttribute('aria-disabled'), 'false'); option.click();
      assert.equal(list.hidden, true);
      assert.equal(week.value, viewed, 'Year/month menu confirmation only changes the calendar view');
    }
    popup.querySelector(`[data-date="${date}"]`).click();
  }
  for (const dismissal of ['cancel', 'escape', 'outside']) {
    trigger.click(); choose('2036-12-31');
    assert.equal(week.value, viewed, 'Temporary date selection never changes the week');
    assert.equal(popup.hidden, false);
    if (dismissal === 'cancel') popup.querySelector('[data-date-action="cancel"]').click();
    if (dismissal === 'escape') popup.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (dismissal === 'outside') d.body.click();
    assert.equal(popup.hidden, true);
    trigger.click();
    assert.equal(popup.querySelector('[data-date][aria-selected="true"]').dataset.date, viewed, 'Canceled date does not leak on reopen');
    popup.querySelector('[data-date-action="cancel"]').click();
    assert.equal(before(), initial);
  }
  for (const view of ['calendarPanel', 'dropdownPanel']) {
    d.querySelector(`[data-method="${view}"]`).click();
    trigger.click(); choose('2036-12-31'); popup.querySelector('[data-date-action="confirm"]').click();
    assert.equal(week.value, '2036-12-29');
    d.getElementById('nextCalendarWeek').click(); assert.equal(week.value, '2037-01-05');
    d.getElementById('previousCalendarWeek').click(); assert.equal(week.value, '2036-12-29');
    d.getElementById('todayCalendarWeek').click(); assert.equal(week.value, viewed);
    assert.deepEqual(['coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value), scope);
    assert.equal(before(), initial, 'Week navigation in both views does not touch draft/storage/scope');
  }
  const fields = d.getElementById('coachEditingRangeFields');
  assert.equal(fields.closest('[hidden], .is-hidden'), null);
  assert.equal(d.querySelector('#coachEditingRangeTrigger, #coachEditingRangeSummary, #closeCoachEditingRange'), null);
  d.querySelector('[data-method="calendarPanel"]').click();
  const hint = d.getElementById('calendarPaintHint'), selection = d.getElementById('coachOpenSelectionStatus');
  assert(hint.hidden && !hint.textContent && selection.hidden && !selection.textContent, 'Empty tool/selection states leave no permanent explanations');
  const zoom = () => d.querySelector('#calendarRinkOptions [data-rink="Zoom"]');
  zoom().click(); assert(hint.hidden && !hint.textContent && zoom().getAttribute('aria-pressed') === 'true');
  d.querySelector('#calendarRinkOptions [data-rink=""]').click(); assert(hint.hidden && !hint.textContent);
  const block = [...d.querySelectorAll('#dragCalendar .calendar-open-block')].find(node => node.getAttribute('aria-label').includes('14:07'));
  assert(block); block.click();
  assert(!selection.hidden && selection.textContent.includes('14:07–15:13'));
  const calendar = d.getElementById('dragCalendar');
  calendar.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }));
  assert(selection.textContent.includes('已复制 1 段') && !selection.hidden);
  d.querySelector('#dragCalendar .calendar-cell[data-day-index="2"][data-minutes="900"]').click();
  assert(selection.textContent.includes('目标 2035-01-03 15:00'));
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
