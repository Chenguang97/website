import assert from 'node:assert/strict';
import { studentHistoryView } from '../js/student/history-view.mjs';
import { addCalendarDays } from '../js/domain/calendar-date.mjs';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
const rows = Array.from({ length: 2400 }, (_, i) => ({ slot: { id: `b${i}`, date: addCalendarDays('2020-01-06', i * 7) }, category: i % 3 ? 'upcoming' : 'cancelled' }));
const selection = { view: 'list', status: 'all', range: 'all', date: '2035-01-01', page: 0 };
const before = JSON.stringify(rows), ids = new Set(), calendarIds = new Set();
const start = performance.now();
for (let page = 0; page < 600; page++) {
  const list = studentHistoryView(rows, { ...selection, page }, '2035-01-01');
  assert.equal(list.total, 2400); assert.equal(list.weeks.length, 4);
  for (const week of list.weeks) {
    const calendar = studentHistoryView(rows, { ...selection, page, view: 'calendar', calendarDate: week }, '2035-01-01');
    assert.equal(calendar.total, 2400); assert.deepEqual(calendar.weeks, [week]);
    assert.deepEqual(calendar.rows, list.rows.filter(row => row.slot.date === week), 'Each explicit calendar week contains all matching list facts, independent of the list page.');
    calendar.rows.forEach(row => calendarIds.add(row.slot.id));
  }
  list.rows.forEach(row => ids.add(row.slot.id));
}
assert.equal(ids.size, 2400); assert.equal(calendarIds.size, 2400); assert.equal(JSON.stringify(rows), before);
assert.equal(studentHistoryView(rows, { ...selection, status: 'cancelled' }, '2035-01-01').total, 800);
const ownership = (id, start, end, extra = {}) => ({ id, coachId: 'coach1', date: '2035-01-01', start, end, location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One', email: 'one@test.local' }, lessonId: 'l30', lessonDuration: 30, lessonPrice: 60, status: 'Booked', ...extra });
const fixture = setup({ slots: [ownership('future', '08:30', '09:00', { status: '旧版自定义确认' }), ownership('past', '07:00', '07:30'), ownership('cancelled', '10:00', '10:30', { status: 'Cancelled' }), { id: 'foreign-busy', coachId: 'coach1', date: '2035-01-01', start: '11:00', end: '11:30', location: 'Zoom', booked: true, studentUserId: 's2', student: { name: 'Private other' } }] });
const page = await freshStudentExperience({ fixture });
try {
  const { $, api, w, doc } = page;
  const model = api.readStudentHistoryModel(api.readStudentHistoryState());
  assert.deepEqual([...model.rows].map(row => row.slot.id).sort(), ['cancelled', 'future', 'past']);
  assert.equal(model.rows.find(row => row.slot.id === 'future').category, 'upcoming', 'Status must use Phoenix product clock in every host TZ.');
  assert.equal(model.rows.find(row => row.slot.id === 'future').statusLabel, '旧版自定义确认', 'Existing nonstandard legacy status text must pass through the shared pure presenter.');
  assert.equal(model.rows.find(row => row.slot.id === 'past').category, 'completed');
  assert.equal(model.rows.find(row => row.slot.id === 'cancelled').category, 'cancelled');
  assert(!doc.body.textContent.includes('Private other'));
  const tabs = [...doc.querySelectorAll('.student-page-tab')];
  assert.equal(doc.querySelectorAll('.student-tab-liquid').length, 1);
  const path = $('.student-tab-liquid path'), initial = path.getAttribute('d');
  tabs[1].click(); page.flush(15); assert.notEqual(path.getAttribute('d'), initial, 'Real shared liquid spring must produce intermediate path frames.');
  page.flush(15); assert([...doc.querySelectorAll('.student-tab-liquid ellipse')].some(bead => Number(bead.getAttribute('rx')) > 0));
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  tabs[1].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(doc.activeElement, tabs[2]); assert.equal(tabs[2].getAttribute('aria-selected'), 'true');
  page.reduced(true); assert.equal(page.frames.size, 0); tabs[1].click(); assert.equal(page.frames.size, 0);
  const listIds = [...doc.querySelectorAll('[data-booking-id]')].map(node => node.dataset.bookingId).sort();
  const listActions = [...doc.querySelectorAll('[data-booking-id] button')].map(node => node.dataset.action).sort();
  function assertHistorySelection(view) {
    for (const button of doc.querySelectorAll('[data-history-view]')) {
      assert(button.classList.contains('student-view-mode-button'), 'Reuse existing day/week button recipe.');
      assert.equal(button.classList.contains('active'), button.dataset.historyView === view);
      assert.equal(button.getAttribute('aria-pressed'), String(button.dataset.historyView === view));
    }
  }
  assertHistorySelection('list');
  $('[data-history-view="calendar"]').click(); assertHistorySelection('calendar');
  assert.deepEqual([...doc.querySelectorAll('[data-booking-id]')].map(node => node.dataset.bookingId).sort(), listIds);
  const detailActions = [];
  for (const trigger of [...doc.querySelectorAll('[data-history-details]')]) {
    trigger.focus(); trigger.click();
    detailActions.push(...[...$('#studentHistoryDetailsBody').querySelectorAll('button[data-action]')].map(button => button.dataset.action));
    $('[data-history-close]').click(); assert.equal(doc.activeElement, trigger);
  }
  assert.deepEqual(detailActions.sort(), listActions, 'Calendar details retain every action from the same list rowset.');
  assert($('#studentHistorySummary').textContent.includes('3 条')); assert.equal(doc.querySelectorAll('.student-history-week-calendar').length, 1);
  $('[data-history-view="list"]').click(); assertHistorySelection('list');
  $('[data-history-view="calendar"]').click(); assertHistorySelection('calendar');
  $('#studentHistoryStatus').value = 'cancelled'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(doc.querySelectorAll('[data-booking-id]').length, 1); assert.equal(doc.querySelector('[data-booking-id]').dataset.bookingId, 'cancelled');
  tabs[0].click(); $('#studentCoachSearch').focus();
  assert.equal($('#studentCoachSearch').getAttribute('aria-expanded'), 'true'); assert($('#studentCoachSearch').closest('fieldset').classList.contains('is-filter-open'));
  $('#studentRinkSearch').focus(); assert($('#studentCoachFilterPanel').classList.contains('is-hidden'));
  $('#studentRinkSearch').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert($('#studentRinkFilterPanel').classList.contains('is-hidden')); assert.equal(doc.activeElement, $('#studentRinkSearch'));
  assert.equal($('#multiCoachRequestTargets').closest('#studentControls'), null); assert($('#multiCoachRequestTargets').closest('details'));
  for (const id of ['Age', 'Specialty', 'Language', 'Style']) assert.equal(doc.querySelector(`#studentCoach${id}Filter`), null, 'Unavailable filtering is not presented as an actionable control');
  const owner = api.initializeStudentApp(); owner.destroy(); assert.equal(doc.querySelectorAll('.student-tab-liquid').length, 0); assert.equal(page.frames.size, 0);
  api.initializeStudentApp(); assert.equal(doc.querySelectorAll('.student-tab-liquid').length, 1);
} finally { page.close(); }
console.log(`Student experience view PASS: bounded 2400-week pagination, all records reachable, same list/calendar IDs/actions, actual product status across host TZ, foreign privacy, real liquid frames/beads/keyboard/reduced/destroy/remount, filter open/Escape and special disclosure. Projection long-sequence ${Math.round(performance.now() - start)}ms.`);
