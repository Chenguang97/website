import assert from 'node:assert/strict';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { addCalendarDays, startOfCalendarWeek } from '../js/domain/calendar-date.mjs';
import { studentHistoryView } from '../js/student/history-view.mjs';
const minutes = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const booking = (id, date, start = '09:00', status = 'Booked') => ({ id, coachId: 'coach1', date, start, end: minutes(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + 30), location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One' }, lessonName: 'Real existing lesson', lessonDuration: 30, lessonPrice: 60, status, unknown: { retained: id } });
const slots = Array.from({ length: 120 }, (_, i) => booking(`dense-${i}`, addCalendarDays('2035-01-01', i % 7), minutes(480 + Math.floor(i / 7) * 30), i % 4 ? 'Booked' : 'Cancelled'));
slots.push(booking('cancelled-overlap', '2035-01-01', '09:00', 'Cancelled'), booking('old-history', '2034-12-18'), booking('far-future', '2036-01-07'));
slots.push(...Array.from({ length: 80 }, (_, i) => booking(`archive-${i}`, addCalendarDays('2010-01-04', i * 7))));
slots.push({ ...booking('foreign-private', '2035-01-01'), studentUserId: 's2', student: { name: 'Foreign Private' } });
const modelRows = slots.filter(slot => slot.id !== 'foreign-private').map(slot => ({ slot, category: slot.status === 'Cancelled' ? 'cancelled' : 'upcoming' }));
const selection = { view: 'calendar', status: 'all', range: 'week', date: '2010-01-04', calendarDate: '2035-01-01', page: 20 };
const beforeModel = JSON.stringify({ modelRows, selection });
const projected = studentHistoryView(modelRows, selection, '2035-01-01');
assert.equal(projected.rows.length, 121, 'List range and page must never truncate the viewed calendar week.');
assert.deepEqual(projected.weeks, ['2035-01-01']); assert.equal(projected.pages, 1);
assert.equal(JSON.stringify({ modelRows, selection }), beforeModel);
const page = await freshStudentExperience({ fixture: setup({ slots }) });
try {
  const { $, api, doc, w } = page;
  const business = JSON.stringify(page.store.readWorkspace()), ownerBefore = JSON.stringify(api.readStudentHistoryState());
  assert.equal(api.readStudentHistoryState().view, 'list', 'Reordering controls must not change the existing list default.');
  assert.deepEqual([...doc.querySelectorAll('[data-history-view]')].map(button => button.dataset.historyView), ['calendar','list']);
  assert.equal($('[data-history-view="list"]').getAttribute('aria-pressed'), 'true');
  $('[data-student-panel="studentBookingsPanel"]').click();
  assert.equal(doc.querySelectorAll('.student-history-liquid').length, 1);
  assert.equal(doc.querySelector('[data-history-page], #studentHistoryRange, #studentHistoryDate'), null, 'One shared week replaces the independent list range/page entry.');
  const listState = api.readStudentHistoryState(), listIds = [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
  const ids = () => [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
  const one = expected => {
    assert.equal(doc.querySelectorAll('.student-history-week-calendar').length, 1);
    assert.equal(doc.querySelectorAll('.student-history-calendar').length, 1);
    assert.equal(doc.querySelectorAll('.student-history-calendar .calendar-day').length, 7);
    assert.equal(doc.querySelector('.student-history-pagination'), null);
    if (expected) assert.deepEqual(ids(), [...expected].sort());
  };
  const liquidPath = $('.student-history-liquid path'), initialShape = liquidPath.getAttribute('d');
  $('[data-history-view="calendar"]').click(); page.flush(4);
  assert.notEqual(liquidPath.getAttribute('d'), initialShape, 'Calendar/list switch uses the actual shared liquid animation.');
  const currentIds = slots.filter(slot => slot.date >= '2035-01-01' && slot.date < '2035-01-08' && slot.studentUserId === 's1').map(slot => slot.id);
  one(currentIds); assert.equal(currentIds.length, 121); assert($('#studentHistorySummary').textContent.includes('本周 121 条'));
  assert.equal(api.readStudentHistoryState().date, listState.date);
  assert.deepEqual(ids(), listIds, 'List and calendar show identical IDs for their shared week.');
  const active = $('[data-history-details="dense-14"]'), cancelled = $('[data-history-details="cancelled-overlap"]');
  assert.notEqual(active.style.marginLeft, cancelled.style.marginLeft, 'Cancelled + rebooked same-time records remain separate reachable lanes.');
  for (const button of [active,cancelled]) { button.focus(); button.click(); assert($('#studentHistoryDetailsDialog').open); $('[data-history-close]').click(); assert.equal(doc.activeElement, button); }
  assert(!doc.querySelector('#studentOwnBookings').textContent.includes('Foreign Private'));
  const paintSnapshot = JSON.stringify(api.readStudentHistoryState());
  for (let i = 0; i < 4; i++) api.renderStudentOwnBookings();
  assert.equal(JSON.stringify(api.readStudentHistoryState()), paintSnapshot); one(currentIds);
  $('[data-history-calendar-step="-7"]').click(); one([]);
  assert.equal(api.readStudentHistoryState().date, '2034-12-25');
  $('[data-history-calendar-step="-7"]').click(); one(['old-history']);
  $('[data-history-calendar-step="0"]').click(); one(currentIds);
  const popover = $('#studentHistoryDatePopover'), trigger = $('#studentHistoryDateTrigger');
  function stage(value) {
    if (popover.hidden) trigger.click();
    const [year,month] = value.split('-').map(Number);
    for (const [selector,chosen] of [['[data-date-year]',year],['[data-date-month]',month-1]]) {
      const control=popover.querySelector(selector); control.click(); doc.getElementById(control.getAttribute('aria-controls')).querySelector(`[data-value="${chosen}"]`).click();
    }
    popover.querySelector(`[data-date="${value}"]`).click();
  }
  stage('2035-12-31'); one(currentIds);
  popover.querySelector('[data-date-action="cancel"]').click(); one(currentIds); assert.equal(doc.activeElement, trigger);
  stage('2035-12-31'); doc.dispatchEvent(new w.KeyboardEvent('keydown', { key:'Escape', bubbles:true })); one(currentIds); assert(popover.hidden);
  stage('2035-12-31'); doc.body.click(); one(currentIds); assert(popover.hidden);
  stage('2035-12-31'); popover.querySelector('[data-date-action="confirm"]').click(); one([]);
  const cross = startOfCalendarWeek('2035-12-31'); assert.equal(api.readStudentHistoryModel(api.readStudentHistoryState()).week, cross);
  assert($('#studentHistoryWeekTitle').textContent.includes('2036年'), 'The selected cross-year week must have an unambiguous range.');
  $('[data-history-calendar-step="7"]').click(); one(['far-future']);
  $('[data-history-calendar-step="0"]').click(); one(currentIds);
  $('#studentHistoryStatus').value='cancelled'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change',{bubbles:true}));
  const cancelledIds=slots.filter(slot=>currentIds.includes(slot.id)&&slot.status==='Cancelled').map(slot=>slot.id); one(cancelledIds);
  await api.studentCommands.refresh(); one(cancelledIds);
  const preserved = api.readStudentHistoryState(); api.initializeStudentApp().destroy(); api.initializeStudentApp(); one(cancelledIds);
  assert.deepEqual(api.readStudentHistoryState(),preserved); assert.equal(doc.querySelectorAll('.student-history-liquid').length,1);
  $('#studentHistoryStatus').value='all'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change',{bubbles:true})); one(currentIds);
  // Calendar and list now share one date owner; archived dates remain reachable.
  $('[data-history-view="list"]').click(); api.renderStudentOwnBookings(); assert.deepEqual(ids(),listIds);
  stage('2034-12-18'); popover.querySelector('[data-date-action="confirm"]').click(); assert.deepEqual(ids(),['old-history']);
  const rangeState=api.readStudentHistoryState(); $('[data-history-view="calendar"]').click(); one(['old-history']);
  assert.equal(api.readStudentHistoryState().date,rangeState.date);
  $('[data-history-view="list"]').click(); assert.deepEqual(ids(),['old-history']);
  const listButton=$('[data-history-view="list"]'); listButton.focus(); listButton.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); one(['old-history']);
  assert.equal(doc.activeElement,$('[data-history-view="calendar"]')); assert.equal($('[data-history-view="calendar"]').getAttribute('aria-pressed'),'true');
  assert.equal(page.posts.length,0); assert.equal(JSON.stringify(page.store.readWorkspace()),business,'Navigation/filter/refresh/view changes never modify stored bookings, IDs, counts or unknown fields.');
  assert(ownerBefore.includes('"view":"list"'));
} finally { page.close(); }
console.log('Student single-week history PASS: one empty/populated 7-day calendar, 121 events untruncated, shared list/calendar week and archived reachability, week/today/cross-year/shared confirm/cancel/Escape/outside, status/refresh/remount, detail lanes, native keyboard/liquid/default-list and zero booking mutations.');

// Match the reported three-week shape without inferring duplicate business data.
const threeSlots = ['2026-12-10','2026-12-17','2026-12-24'].map((date,i)=>booking(`separate-week-${i}`,date));
const threePage = await freshStudentExperience({ fixture: setup({ slots: threeSlots }) });
try {
  const { api, $, doc } = threePage;
  const allIds = () => [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node=>node.dataset.bookingId).sort();
  const expected = threeSlots.map(slot=>slot.id).sort(), business = JSON.stringify(threePage.store.readWorkspace());
  assert.deepEqual(allIds(),[], 'The current shared week excludes historical weeks; data remains reachable by date.');
  $('[data-history-view="calendar"]').click();
  for (const slot of threeSlots) {
    api.changeStudentHistory({date:slot.date}); api.renderStudentOwnBookings();
    assert.equal(doc.querySelectorAll('.student-history-calendar').length,1);
    assert.equal(doc.querySelectorAll('.student-history-calendar .calendar-day').length,7);
    assert.deepEqual(allIds(),[slot.id]);
    $('[data-history-view="list"]').click(); assert.deepEqual(allIds(),[slot.id]);
    $('[data-history-view="calendar"]').click();
  }
  api.changeStudentHistory({date:'2027-01-11'}); api.renderStudentOwnBookings();
  assert.equal(doc.querySelectorAll('.student-history-calendar').length,1); assert.equal(doc.querySelectorAll('.student-history-calendar .calendar-day').length,7); assert.deepEqual(allIds(),[]);
  $('[data-history-view="list"]').click(); assert.deepEqual(allIds(),[]);
  assert.deepEqual(threePage.store.readWorkspace().data.slots.map(slot=>slot.id).sort(),expected, 'All three underlying bookings remain intact even in an empty viewed week.');
  assert.equal(JSON.stringify(threePage.store.readWorkspace()),business); assert.equal(threePage.posts.length,0);
} finally { threePage.close(); }
console.log('Student three-week data regression PASS: three distinct appointments preserved, list/calendar share exactly one corresponding week at a time, empty week still seven days, no mutation.');
