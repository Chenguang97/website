import assert from 'node:assert/strict';
import { bookingChangeLogView, BookingChangeLog } from '../js/ui/booking-change-log.mjs';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

const renderBookingChangeLog = (log, options = {}) => renderToStaticMarkup(createElement(BookingChangeLog, { log, ...options }));

const log = [
  { at: '2035-01-01T16:05:00.000Z', actorId: 'c1', actorRole: 'coach', actorName: 'Real Coach', fields: ['attendeeName', 'note'], before: { attendeeName: 'One', note: '' }, after: { attendeeName: 'Kid <b>', note: 'Bring skates' } },
  { at: '2035-01-02T17:30:00.000Z', actorId: 'c1', actorRole: 'coach', actorName: 'Real Coach', fields: ['start', 'end'], before: { start: '09:00', end: '09:30' }, after: { start: '11:00', end: '11:30' } },
  { at: '2035-01-02T18:00:00.000Z', actorId: 's1', actorRole: 'student', actorName: 'One', fields: ['location'], before: { location: 'A' }, after: { location: 'B' } },
];
// Pure view: newest first, viewer shown as 你, start/end merged into one time row, empty values labelled.
const view = bookingChangeLogView(log, { viewerId: 's1', timeZone: 'America/Phoenix' });
assert.deepEqual(view.map(entry => entry.who), ['你', '教练 Real Coach', '教练 Real Coach']);
assert.equal(view[1].when, '1月2日 10:30');
assert.deepEqual(view[1].changes, [{ field: 'time', before: '09:00–09:30', after: '11:00–11:30' }]);
assert.deepEqual(view[2].changes, [{ field: 'attendeeName', before: 'One', after: 'Kid <b>' }, { field: 'note', before: '（空）', after: 'Bring skates' }]);
// Same timestamp: the later log entry is shown first.
const tie = bookingChangeLogView([{ ...log[0], at: '2035-01-05T00:00:00.000Z', fields: ['note'], before: { note: 'a' }, after: { note: 'first' } }, { ...log[0], at: '2035-01-05T00:00:00.000Z', fields: ['note'], before: { note: 'first' }, after: { note: 'second' } }], { timeZone: 'UTC' });
assert.deepEqual(tie.map(entry => entry.changes[0].after), ['second', 'first']);
assert(renderBookingChangeLog(log, { timeZone: 'UTC' }).includes('<span class="booking-change-next"><span class="booking-change-arrow"'), 'Arrow and new value wrap together.');
assert.equal(renderBookingChangeLog([]), ''); assert.equal(renderBookingChangeLog(undefined), '');
const html = renderBookingChangeLog(log, { viewerId: 's1', timeZone: 'America/Phoenix' });
assert(html.includes('Kid &lt;b&gt;') && !html.includes('Kid <b>'), 'Logged values are escaped.');

// Real student entry: the server projection's changeLog shows on the booking card and in its details dialog.
const booking = { id: 'changed', coachId: 'coach1', date: '2035-01-03', start: '11:00', end: '11:30', location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'Kid <b>', note: 'Bring skates' }, lessonId: 'l30', lessonName: 'Lesson30', lessonDuration: 30, lessonPrice: 60, status: 'Booked', changeLog: log };
const plain = { ...booking, id: 'plain', date: '2035-01-04', changeLog: undefined, student: { name: 'One', note: '' } };
const page = await freshStudentExperience({ fixture: setup({ slots: [booking, plain] }) });
try {
  const { $, doc } = page;
  $('[data-student-panel="studentBookingsPanel"]').click();
  const card = $('#studentOwnBookings [data-booking-id="changed"]');
  const details = card.querySelector('details.booking-change-log'); assert(details, 'Changed booking shows its change log.');
  assert.equal(details.open, false, 'The log starts collapsed.');
  assert.match(details.querySelector('summary').textContent, /修改记录\s*3/);
  assert.deepEqual([...details.querySelectorAll('.booking-change-meta strong')].map(node => node.textContent), ['你', '教练 Real Coach', '教练 Real Coach']);
  assert.match(details.textContent, /时间09:00–09:30→11:00–11:30/);
  assert.equal($('#studentOwnBookings [data-booking-id="plain"]').querySelector('.booking-change-log'), null, 'Unchanged bookings show no empty log.');
  $('[data-history-view="calendar"]').click();
  const trigger = $('[data-history-details="changed"]'); trigger.click();
  assert($('#studentHistoryDetailsDialog').open); assert($('#studentHistoryDetailsBody .booking-change-log'), 'Details dialog shows the change log.');
  $('#studentHistoryDetailsBody .booking-change-log summary').click();
  assert($('#studentHistoryDetailsDialog').open, 'Expanding the log does not close the details dialog.');
  assert.equal(doc.querySelectorAll('#studentHistoryDetailsBody .booking-change-entry').length, 3);
  console.log('Booking change log PASS: pure newest-first view (你/role name, merged time, empty labels, escaping), student list card + details dialog, collapsed by default, absent when unchanged.');
} finally { page.close(); }
