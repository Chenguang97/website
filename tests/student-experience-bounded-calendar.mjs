import assert from 'node:assert/strict';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { addCalendarDays } from '../js/domain/calendar-date.mjs';
const slots = Array.from({ length: 100 }, (_, i) => ({ id: `long-${i}`, coachId: 'coach1', date: addCalendarDays('2030-01-07', i * 7), start: '10:00', end: '10:30', location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One' }, lessonPrice: 60, lessonDuration: 30, status: i % 2 ? 'Booked' : 'Cancelled' }));
const page = await freshStudentExperience({ fixture: setup({ slots }) });
try {
  const { $, api, doc } = page;
  const verify = () => {
    assert.equal(api.readStudentHistoryModel(api.readStudentHistoryState()).total, 100);
    assert.equal(doc.querySelectorAll('.student-history-week-calendar').length, 0);
    assert.equal(doc.querySelectorAll('.student-booking-section').length, 4, 'Original list pagination still includes four populated weeks.');
    assert.equal(doc.querySelectorAll('[data-booking-id]').length, 4);
    assert(doc.querySelectorAll('.student-history-cell').length <= 600, 'A page must never expand all historical week grids.');
    return [...doc.querySelectorAll('[data-booking-id]')].map(node => node.dataset.bookingId).sort();
  };
  const first = verify();
  $('[data-history-page="1"]').click(); const second = verify(); assert(!second.some(id => first.includes(id)));
  api.changeStudentHistory({ page: 24 }); api.renderStudentOwnBookings(); const last = verify(); assert(!last.some(id => first.includes(id)));
  assert($('.student-history-pagination').textContent.includes('第 25 / 25 页'));
  assert($('#studentHistorySummary').textContent.includes('100 条预约'));
  $('[data-history-view="calendar"]').click();
  const reached = [];
  for (const id of last) {
    api.changeStudentHistory({ calendarDate: slots.find(slot => slot.id === id).date }); api.renderStudentOwnBookings();
    assert.equal(doc.querySelectorAll('.student-history-week-calendar').length, 1);
    assert.equal(doc.querySelectorAll('.student-history-calendar .calendar-day').length, 7);
    const weekIds = [...doc.querySelectorAll('[data-booking-id]')].map(node => node.dataset.bookingId);
    assert.deepEqual(weekIds, [id]); reached.push(...weekIds);
    assert.equal(doc.querySelector('.student-history-pagination'), null);
  }
  assert.deepEqual(reached.sort(), last, 'Every final-page history record remains reachable in its own calendar week.');
  $('[data-history-view="list"]').click(); assert.deepEqual([...doc.querySelectorAll('[data-booking-id]')].map(node => node.dataset.bookingId).sort(), last);
  assert.equal(doc.querySelectorAll('.student-history-cell').length, 0);
} finally { page.close(); }
console.log('Student actual 100-week DOM PASS: original list pages 2/25 and all records retained; one seven-day calendar per viewed week, every final-page ID reachable, no calendar pagination, list page restored.');
