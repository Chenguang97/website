import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import './js/coach-entry.js';
    export { initializeCoachApp } from './js/coach/app.js';
    export { renderExceptionDragCalendar } from './js/coach/bookings/calendar-render.js';
    export { initializeCoachScheduleDatePicker } from './js/coach/bookings/date-picker.js';
    export { captureCoachBookingReadModel } from './js/coach/bookings/read-model.js';
    export { setAppliedCoachBookingStudentKeys, getAppliedCoachBookingStudentKeys } from './js/coach/bookings/filter-state.js';
    export { setBookingListPeriod, getBookingListPeriod } from './js/coach/bookings/view-state.js';
    export { todayIso, startOfWeekIso } from './js/core/utils-data.js';
    export { readScheduleState, readAvailabilityChanges } from './js/core/state.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'weekTest', platform: 'browser',
})).outputFiles[0].text;
const errors = [], vc = new VirtualConsole();
vc.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://website.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  },
});
try {
  const w = dom.window, d = w.document;
  w.eval(source);
  const api = w.weekTest, app = api.initializeCoachApp();
  const input = d.getElementById('exceptionCalendarWeekStart');
  const trigger = d.getElementById('coachScheduleDateTrigger');
  const panel = d.getElementById('coachScheduleDatePopover');
  const title = d.getElementById('coachScheduleWeekRange');
  const picker = api.initializeCoachScheduleDatePicker();
  const snapshot = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), storage: { ...w.localStorage } });
  const initial = snapshot();
  const showWeek = value => { input.value = value; api.renderExceptionDragCalendar(); };
  const action = name => panel.querySelector(`[data-date-action="${name}"]`).click();
  const select = date => {
    const button = panel.querySelector(`[data-date="${date}"]`);
    assert.ok(button, `Date ${date} is available in this view`); button.click();
  };
  assert.equal(title.closest('h4')?.className, 'date-navigation-heading booking-week-title');
  assert.equal(title.closest('button'), trigger, 'Week title and left calendar icon share one native trigger');
  assert.equal(trigger.textContent.trim(), title.textContent.trim());
  assert.equal(trigger.querySelector('svg use').getAttribute('href'), '../assets/control-icons.svg#calendar-grid');
  assert.equal(d.querySelector('.bookings-panel .coach-booking-date-filter'), null);
  assert.equal(d.getElementById('todayScheduleWeek').textContent, '今天');
  assert.equal(d.querySelectorAll('#exceptionCalendarWeekStart').length, 1);
  assert.equal(api.initializeCoachScheduleDatePicker(), picker, 'One picker owner');
  showWeek('2026-12-28');
  assert.equal(title.textContent, '2026年12月28日—2027年1月3日');
  d.getElementById('nextScheduleWeek').click();
  assert.equal(input.value, '2027-01-04');
  assert.equal(api.captureCoachBookingReadModel().weekStart, input.value);
  const headers = [...d.querySelectorAll('#exceptionDragCalendar .calendar-day')];
  assert.equal(headers.length, 7);
  assert.equal(headers[0].dataset.date, '2027-01-04');
  assert.equal(headers[6].dataset.date, '2027-01-10');
  d.getElementById('previousScheduleWeek').click();
  assert.equal(input.value, '2026-12-28');
  trigger.click(); assert.equal(picker.isOpen, true);
  select('2027-01-03'); assert.equal(input.value, '2026-12-28');
  action('cancel'); assert.equal(input.value, '2026-12-28');
  assert.equal(d.activeElement, trigger, 'Cancel restores trigger focus');
  trigger.click();
  assert.equal(panel.querySelector('[data-date="2026-12-28"]').getAttribute('aria-selected'), 'true', 'Reopen resets same-week temporary selection too');
  action('next-month'); select('2027-01-15');
  assert.equal(input.value, '2026-12-28', 'Browsing and temporary date do not commit');
  d.body.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.equal(picker.isOpen, false); assert.equal(input.value, '2026-12-28');
  trigger.click();
  assert.equal(panel.querySelector('[data-date="2026-12-28"]').getAttribute('aria-selected'), 'true');
  action('next-month'); select('2027-01-15'); action('confirm');
  assert.equal(input.value, '2027-01-11'); assert.equal(picker.isOpen, false);
  assert.equal(title.textContent, '2027年1月11日—1月17日');
  assert.equal(api.captureCoachBookingReadModel().weekStart, '2027-01-11');
  assert.ok(d.querySelector('#exceptionDragCalendar .calendar-cell[data-day-index="0"]'));
  showWeek('2024-02-26'); trigger.click(); select('2024-02-29');
  action('confirm'); assert.equal(input.value, '2024-02-26');
  d.getElementById('nextScheduleWeek').click(); assert.equal(input.value, '2024-03-04');
  d.getElementById('previousScheduleWeek').click(); assert.equal(input.value, '2024-02-26');
  trigger.click(); select('2024-03-03');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(picker.isOpen, false); assert.equal(input.value, '2024-02-26');
  trigger.click();
  const keyboardDate = panel.querySelector('[data-date="2024-02-29"]');
  keyboardDate.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(input.value, '2024-02-26', 'Keyboard selection also waits for confirmation');
  action('cancel');
  d.getElementById('todayScheduleWeek').click();
  assert.equal(input.value, api.startOfWeekIso(api.todayIso()));
  api.setBookingListPeriod('past');
  api.setAppliedCoachBookingStudentKeys(['navigation-student']);
  const selectedKeys = JSON.stringify(api.getAppliedCoachBookingStudentKeys());
  api.renderExceptionDragCalendar();
  const students = d.getElementById('coachBookingStudentSummary').textContent;
  const legend = d.getElementById('scheduleLegend').innerHTML;
  d.getElementById('nextScheduleWeek').click();
  assert.equal(api.getBookingListPeriod(), 'past');
  assert.equal(JSON.stringify(api.getAppliedCoachBookingStudentKeys()), selectedKeys, 'Applied student filter survives navigation');
  assert.equal(d.getElementById('coachBookingStudentSummary').textContent, students);
  assert.equal(d.getElementById('scheduleLegend').innerHTML, legend, 'Location legend preserved');
  assert.equal(snapshot(), initial, 'Navigation never changes business data, dirty state or storage');
  picker.open(); app.destroy(); assert.equal(panel.hidden, true);
  const stopped = input.value; trigger.click(); d.getElementById('nextScheduleWeek').click();
  assert.equal(input.value, stopped); assert.equal(panel.hidden, true);
  const rebuilt = api.initializeCoachApp();
  showWeek('2026-12-28'); d.getElementById('nextScheduleWeek').click();
  assert.equal(input.value, '2027-01-04', 'Reinitialization advances exactly once');
  trigger.click(); assert.equal(panel.querySelectorAll('[data-date-action="confirm"]').length, 1);
  rebuilt.destroy(); assert.equal(panel.hidden, true);
  assert.deepEqual(errors, []);
  process.stdout.write('Booking week navigation PASS: separate controls, confirm/cancel/outside/Escape/reopen, year/leap boundaries, today, shared week projection, preserved state, destroy/reinit.\n');
} finally { dom.window.close(); }
