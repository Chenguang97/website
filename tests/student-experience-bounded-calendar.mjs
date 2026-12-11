import { confirmHistoryDate } from './navigation-support/history-date.mjs';
import assert from 'node:assert/strict';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { addCalendarDays } from '../js/domain/calendar-date.mjs';
const history = Array.from({ length: 100 }, (_, i) => ({ id: `long-${i}`, coachId: 'coach1', date: addCalendarDays('2030-01-07', i * 7), start: '10:00', end: '10:30', location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One' }, lessonPrice: 60, lessonDuration: 30, status: i % 2 ? 'Booked' : 'Cancelled' }));
const current = Array.from({ length: 12 }, (_, i) => ({ ...history[0], id: `current-${i}`, date: addCalendarDays('2035-01-01', Math.floor(i / 2)), start: i % 2 ? '11:00' : '10:00', end: i % 2 ? '11:30' : '10:30' }));
const slots = [...history, ...current];
const page = await freshStudentExperience({ fixture: setup({ slots }) });
try {
  const { $, api, doc } = page;
  $('[data-student-panel="studentBookingsPanel"]').click();
  const business = JSON.stringify(page.store.readWorkspace());
  const reached = new Set();
  function verifyBothViews(expected) {
    const expectedIds = expected.map(slot => slot.id).sort();
    for (const view of ['list', 'calendar']) {
      $(`[data-history-view="${view}"]`).click();
      assert.equal(api.readStudentHistoryModel(api.readStudentHistoryState()).total, expected.length);
      const actual = [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
      assert.deepEqual(actual, expectedIds, `${view} exposes every record in the same viewed week, without duplication.`);
      actual.forEach(id => reached.add(id));
      assert.equal(doc.querySelector('.student-history-pagination'), null, 'The retired independent history pages must not return.');
      assert.equal(doc.querySelectorAll('.student-history-week-calendar').length, view === 'calendar' ? 1 : 0);
      if (view === 'calendar') {
        assert.equal(doc.querySelectorAll('.student-history-calendar .calendar-day').length, 7);
        assert(doc.querySelectorAll('.student-history-cell').length <= 600, 'Only one bounded seven-day calendar is mounted.');
      } else assert.equal(doc.querySelectorAll('.student-history-cell').length, 0);
    }
  }
  verifyBothViews(current);
  confirmHistoryDate(doc, history[0].date);
  for (const [index, slot] of history.entries()) {
    if (index) $('[data-history-calendar-step="7"]').click();
    verifyBothViews([slot]);
  }
  assert.deepEqual([...reached].sort(), slots.map(slot => slot.id).sort(), 'All 100 historical weeks and all current-week records remain reachable through real navigation.');
  confirmHistoryDate(doc, '2034-01-02'); verifyBothViews([]);
  confirmHistoryDate(doc, current[0].date); verifyBothViews(current);
  assert.equal(JSON.stringify(page.store.readWorkspace()), business, 'Browsing every historical week and switching views never changes or loses business data.');
  assert.equal(page.posts.length, 0, 'History navigation never issues a business command.');
} finally { page.close(); }
console.log('Student actual 100-week DOM PASS: exact current-week collection, every historical ID reachable in both views, one bounded seven-day calendar, no duplicates/data loss/business writes.');
