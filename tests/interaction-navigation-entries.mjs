import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

const entries = {
  coach: [['availabilityWeekTrigger', 'availabilityWeekRange'], ['coachScheduleDateTrigger', 'coachScheduleWeekRange']],
  student: [['studentDateTrigger', 'studentViewDateRange'], ['studentHistoryDateTrigger', 'studentHistoryWeekTitle']],
};
for (const [role, controls] of Object.entries(entries)) {
  const page = new JSDOM(fs.readFileSync(`${role}/index.html`, 'utf8'));
  try {
    const d = page.window.document;
    for (const [triggerId, titleId] of controls) {
      const trigger = d.getElementById(triggerId), title = d.getElementById(titleId);
      assert.equal(trigger.tagName, 'BUTTON'); assert.equal(trigger.type, 'button');
      assert(trigger.classList.contains('date-navigation-title'));
      assert(trigger.contains(title), 'Rendered title is part of the one native clickable group');
      assert.equal(trigger.getAttribute('aria-labelledby'), titleId);
      const icon = trigger.firstElementChild;
      assert.equal(icon.tagName.toLowerCase(), 'svg');
      assert.equal(icon.querySelector('use').getAttribute('href'), '../assets/control-icons.svg#calendar-grid');
      const navigation = trigger.closest('.date-navigation-heading').parentElement;
      const actions = navigation.querySelector('.date-navigation-actions');
      assert.deepEqual([...actions.querySelectorAll('button')].map(button => button.textContent.trim()), ['‹', '今天', '›']);
      assert.equal(actions.querySelector('.date-nav-calendar, svg'), null, 'No separate right calendar control remains');
      assert.equal(d.querySelectorAll(`#${triggerId}`).length, 1);
      assert(d.getElementById(trigger.getAttribute('aria-controls')));
      trigger.focus(); assert.equal(d.activeElement, trigger);
    }
    if (role === 'coach') {
      assert.equal(d.getElementById('coachPlannerFrom').tagName, 'INPUT');
      assert.equal(d.getElementById('coachPlannerTo').tagName, 'INPUT');
      assert.equal(d.getElementById('calendarWeekStart').type, 'hidden');
    }
  } finally { page.window.close(); }
}
const source = (await build({ stdin: { resolveDir: process.cwd(), contents: `
  export { ready } from './js/coach-entry.js';
  export { initializeCoachApp } from './js/coach/app.js';
  export { readScheduleState, readAvailabilityChanges, readAvailabilityHistory } from './js/core/state.js';
` }, bundle: true, write: false, format: 'iife', globalName: 'navigationTest' })).outputFiles[0].text;
const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
const page = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://navigation.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ['2035-01-01T12:00:00-07:00'])); }
      static now() { return new NativeDate('2035-01-01T12:00:00-07:00').getTime(); }
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  },
});
try {
  const w = page.window, d = w.document;
  installStaticServiceTransport(w); w.eval(source); assert.equal((await w.navigationTest.ready).ok, true);
  const api = w.navigationTest;
  const business = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), history: api.readAvailabilityHistory() });
  const original = business();
  const scope = ['coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value);
  for (const [panel, triggerId, titleId, valueId, nextId, previousId, todayId] of [
    ['availabilityPanel', 'availabilityWeekTrigger', 'availabilityWeekRange', 'calendarWeekStart', 'nextCalendarWeek', 'previousCalendarWeek', 'todayCalendarWeek'],
    ['bookingsPanel', 'coachScheduleDateTrigger', 'coachScheduleWeekRange', 'exceptionCalendarWeekStart', 'nextScheduleWeek', 'previousScheduleWeek', 'todayScheduleWeek'],
  ]) {
    d.querySelector(`[data-coach-panel="${panel}"]`).click();
    const trigger = d.getElementById(triggerId), title = d.getElementById(titleId), input = d.getElementById(valueId), popup = d.getElementById(trigger.getAttribute('aria-controls'));
    const initial = input.value;
    d.getElementById(nextId).click(); assert.equal(input.value, '2035-01-08');
    d.getElementById(previousId).click(); assert.equal(input.value, initial);
    title.click(); assert.equal(popup.hidden, false, 'Title click opens exactly the same picker owner');
    popup.querySelector('[data-date="2035-01-08"]').click(); assert.equal(input.value, initial);
    popup.querySelector('[data-date-action="cancel"]').click(); assert.equal(input.value, initial);
    assert.equal(d.activeElement, trigger);
    trigger.querySelector('svg').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.equal(popup.hidden, false, 'Left icon click uses the same action');
    popup.querySelector('[data-date="2035-01-08"]').click(); popup.querySelector('[data-date-action="confirm"]').click();
    assert.equal(input.value, '2035-01-08');
    d.getElementById(todayId).click(); assert.equal(input.value, initial);
    if (panel === 'availabilityPanel') {
      d.querySelector('[data-method="dropdownPanel"]').click();
      assert.equal(trigger.closest('[hidden]'), null);
      assert.equal(input.value, initial);
      d.querySelector('[data-method="calendarPanel"]').click();
    }
  }
  assert.equal(business(), original, 'No navigation may mutate booking facts, availability draft or history');
  assert.deepEqual(['coachPlannerFrom', 'coachPlannerTo'].map(id => d.getElementById(id).value), scope);
  const app = api.initializeCoachApp(); app.destroy(); api.initializeCoachApp();
  const input = d.getElementById('exceptionCalendarWeekStart');
  d.getElementById('nextScheduleWeek').click(); assert.equal(input.value, '2035-01-08', 'Reinitialization binds one step handler');
  api.initializeCoachApp().destroy(); assert.deepEqual(errors, []);
} finally { page.window.close(); }
console.log('Interaction navigation entries PASS: all four title/icon groups, only three right actions, real coach title/icon picker confirm/cancel/focus, shared availability views, same raw scope and business/history, remount once. No real browser geometry claim.');
