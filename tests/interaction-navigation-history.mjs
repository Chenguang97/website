import assert from 'node:assert/strict';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { confirmStudentDate } from './fixtures/student-date-picker.mjs';

const booking = (id, date, status = 'Booked') => ({ id, coachId: 'coach1', date, start: '10:07', end: '10:39', location: 'Zoom', booked: true, status, studentUserId: 's1', student: { name: 'One' }, lessonName: 'Existing lesson', lessonDuration: 32, lessonPrice: 77, unknown: { retain: id } });
const slots = [booking('current', '2035-01-02'), booking('cancelled', '2035-01-03', 'Cancelled'), booking('next', '2035-01-09'), booking('past', '2034-12-28'), booking('cross-year', '2036-01-01')];
const page = await freshStudentExperience({ fixture: setup({ slots }) });
try {
  const { api, $, doc, w } = page;
  $('[data-student-panel="studentBookingsPanel"]').click();
  const business = JSON.stringify(page.store.readWorkspace());
  const header = $('#studentHistoryControls'), nav = $('#studentHistoryCalendarNavigation');
  const title = $('#studentHistoryWeekTitle'), trigger = $('#studentHistoryDateTrigger'), popup = $('#studentHistoryDatePopover');
  assert(trigger.contains(title));
  assert.equal(nav.hidden, false, 'List receives the very same date navigation as calendar');
  assert.equal(doc.querySelector('#studentHistoryRange, #studentHistoryDate, [data-history-week-control], [data-history-list-control]'), null, 'Replaced duplicate inputs are actually removed');
  const ids = () => [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
  const week = () => api.readStudentHistoryModel(api.readStudentHistoryState()).week;
  const view = value => {
    $(`[data-history-view="${value}"]`).click();
    assert.equal($('#studentHistoryControls'), header);
    assert.equal($('#studentHistoryCalendarNavigation'), nav);
    assert.equal($('#studentHistoryWeekTitle'), title);
    assert.equal(nav.hidden, false);
    assert.equal(doc.querySelectorAll('.student-history-calendar').length, value === 'calendar' ? 1 : 0);
  };
  assert.equal(api.readStudentHistoryState().view, 'list');
  assert.equal(week(), '2035-01-01'); assert.deepEqual(ids(), ['cancelled', 'current']);
  view('calendar'); assert.deepEqual(ids(), ['cancelled', 'current']);
  $('#studentHistoryStatus').value = 'cancelled'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.deepEqual(ids(), ['cancelled']); view('list'); assert.deepEqual(ids(), ['cancelled']);
  $('[data-history-calendar-step="7"]').click(); assert.equal(week(), '2035-01-08'); assert.deepEqual(ids(), []);
  view('calendar'); assert.equal(week(), '2035-01-08'); assert.deepEqual(ids(), []);
  $('#studentHistoryStatus').value = 'all'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.deepEqual(ids(), ['next']); view('list'); assert.deepEqual(ids(), ['next']);
  $('[data-history-calendar-step="0"]').click(); assert.equal(week(), '2035-01-01');
  $('[data-history-calendar-step="-7"]').click(); assert.equal(week(), '2034-12-25'); assert.deepEqual(ids(), ['past']);
  view('calendar'); assert.deepEqual(ids(), ['past']);
  function stage(date) {
    if (popup.hidden) title.click();
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    const [year, month] = date.split('-').map(Number);
    for (const [selector, value] of [['[data-date-year]', year], ['[data-date-month]', month - 1]]) {
      const control = popup.querySelector(selector); control.click();
      doc.getElementById(control.getAttribute('aria-controls')).querySelector(`[data-value="${value}"]`).click();
    }
    popup.querySelector(`[data-date="${date}"]`).click();
  }
  const before = JSON.stringify(api.readStudentHistoryState());
  for (const close of ['cancel', 'Escape', 'outside']) {
    stage('2035-12-31'); assert.equal(JSON.stringify(api.readStudentHistoryState()), before, 'Draft date does not jump the shared week');
    if (close === 'cancel') popup.querySelector('[data-date-action="cancel"]').click();
    else if (close === 'Escape') doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else doc.body.click();
    assert.equal(popup.hidden, true); assert.equal(JSON.stringify(api.readStudentHistoryState()), before);
    assert.deepEqual(ids(), ['past']);
  }
  stage('2035-12-31'); popup.querySelector('[data-date-action="confirm"]').click();
  assert.equal(week(), '2035-12-31'); assert.deepEqual(ids(), ['cross-year']);
  assert(title.textContent.includes('2036年')); view('list'); assert.deepEqual(ids(), ['cross-year']);
  await api.studentCommands.refresh(); assert.equal(week(), '2035-12-31'); assert.deepEqual(ids(), ['cross-year']);
  const state = JSON.stringify(api.readStudentHistoryState());
  api.initializeStudentApp().destroy(); api.initializeStudentApp();
  assert.equal(JSON.stringify(api.readStudentHistoryState()), state);
  $('[data-history-calendar-step="7"]').click(); assert.equal(week(), '2036-01-07', 'Remount leaves exactly one navigation listener');
  $('[data-history-calendar-step="0"]').click(); assert.equal(week(), '2035-01-01');
  const list = $('[data-history-view="list"]'); list.focus(); list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.equal(doc.activeElement, $('[data-history-view="calendar"]'));
  assert.deepEqual(ids(), ['cancelled', 'current']);

  // The independent course browser remains day-aware and keeps its own date.
  $('[data-student-panel="studentBookPanel"]').click();
  confirmStudentDate(doc, '2035-01-31');
  $('[data-view-mode="day"]').click();
  $('[data-action="student-week"][data-offset="7"]').click(); assert.equal(api.getStudentSelectedDate(), '2035-02-01');
  $('[data-action="student-week"][data-offset="-7"]').click(); assert.equal(api.getStudentSelectedDate(), '2035-01-31');
  $('[data-view-mode="week"]').click();
  $('[data-action="student-week"][data-offset="7"]').click(); assert.equal(api.getStudentSelectedDate(), '2035-02-07');
  $('[data-action="student-today"]').click(); assert.equal(api.getStudentSelectedDate(), '2035-01-01');
  assert.equal(week(), '2035-01-01', 'Course browsing does not modify My Bookings week');
  assert.equal(page.posts.length, 0);
  assert.equal(JSON.stringify(page.store.readWorkspace()), business, 'View/status/date/refresh must not mutate bookings, prices or unknown fields');
} finally { page.close(); }
console.log('Interaction navigation history PASS: one shared week/status/header, list/calendar same results, archived/cross-year date reachability, confirm/cancel/Escape/outside, title click, refresh/remount, keyboard and day/week course navigation; zero business mutations. Injected transport, not real HTTP/browser evidence.');
