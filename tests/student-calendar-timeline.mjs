import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
import assert from 'node:assert/strict';
import { answerConfirmDialogAndSettle } from './fixtures/confirm-dialog.mjs';
import fs from 'node:fs';
import * as cssTree from 'css-tree';
import { studentTimeline, layoutStudentEvents } from '../js/student/calendar-layout.mjs';
import { freshStudentExperience, setup, waitFor } from './fixtures/student-experience.mjs';
import { open } from './product-domain-support/fixture.mjs';
const booking = (id, start, end, extra = {}) => ({ id, coachId: 'coach1', date: '2035-01-01', start, end, location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One', note: 'Keep note' }, lessonId: 'l30', lessonName: 'Existing course', lessonDuration: 30, lessonPrice: 60, status: 'Booked', ...extra });
const slots = [booking('quarter', '09:00', '09:15'), booking('half', '09:15', '09:45'), booking('old-cancel', '09:15', '09:45', { status: 'Cancelled' }), booking('minute', '10:05', '10:35'), booking('midnight', '23:45', '24:00'), booking('past', '07:00', '07:30'), booking('cancellable', '09:00', '09:30', { date: '2035-01-03' }), open('source', '09:05', '17:00')];
const timeline = studentTimeline(slots.filter(slot => slot.booked));
assert.equal(timeline.end, 1440); assert.equal(timeline.start, 420);
assert(timeline.ticks.every((value, i, array) => !i || value - array[i - 1] === 30));
const layout = layoutStudentEvents(slots.filter(slot => slot.booked).map(slot => ({ slot })), timeline.start);
for (const item of layout) { assert.equal(item.offset + timeline.start, Number(item.row.slot.start.slice(0, 2)) * 60 + Number(item.row.slot.start.slice(3))); assert.equal(item.duration, item.end - item.start); }
assert.equal(layout.find(item => item.row.slot.id === 'quarter').duration, 15);
assert.equal(layout.find(item => item.row.slot.id === 'half').duration, 30);
assert.equal(layout.find(item => item.row.slot.id === 'midnight').offset + 15, 1440 - timeline.start);
assert.equal(layout.find(item => item.row.slot.id === 'half').lanes, 2);
assert.notEqual(layout.find(item => item.row.slot.id === 'half').lane, layout.find(item => item.row.slot.id === 'old-cancel').lane);
const page = await freshStudentExperience({ fixture: setup({ slots }) });
try {
  const { $, api, doc, w } = page; w.confirm = () => assert.fail('Native confirm must not be used');
  const allRows = () => [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
  const listIds = allRows(); $('[data-history-view="calendar"]').click(); assert.deepEqual(allRows(), listIds);
  assert($('.student-history-calendar').style.gridTemplateRows.endsWith(',2px)'), '15-minute events have 30px without min-height distortion.');
  const times = [...doc.querySelectorAll('.student-history-calendar .calendar-time')];
  for (let i = 1; i < times.length; i++) assert.equal(Number(times[i].style.gridRow.split('/')[0]) - Number(times[i - 1].style.gridRow.split('/')[0]), 30);
  for (const item of layout) {
    const event = $(`[data-history-details="${item.row.slot.id}"]`);
    assert.equal(event.style.gridRow, `${item.offset + 2} / span ${item.duration}`);
    assert.equal(event.querySelectorAll('button').length, 0, 'Event contains no form/action column able to enlarge its row.');
    event.focus(); event.click(); assert($('#studentHistoryDetailsDialog').open);
    assert($('#studentHistoryDetailsDialog form [data-student-operation-feedback]'), 'Existing service changed presenter remains reachable inside the dialog form.');
    assert($('#studentHistoryDetailsBody').textContent.includes('Existing course')); assert($('#studentHistoryDetailsBody').textContent.includes('$60'));
    if (['past', 'old-cancel'].includes(item.row.slot.id)) assert.equal($('#studentHistoryDetailsBody').querySelectorAll('[data-action]').length, 0);
    $('#studentHistoryDetailsDialog').dispatchEvent(new w.Event('cancel', { cancelable: true })); assert(!$('#studentHistoryDetailsDialog').open); assert.equal(doc.activeElement, event);
  }
  const show = id => { const trigger = $(`[data-history-details="${id}"]`); trigger.focus(); trigger.click(); return trigger; };
  let trigger = show('half'); $('#studentHistoryDetailsBody [data-action="modify-student-booking"]').click();
  assert(!$('#studentHistoryDetailsDialog').open); assert($('#bookingDialog').open); assert.equal($('#bookingSlotId').value, 'half');
  $('#closeDialog').click(); assert.equal(doc.activeElement, trigger);
  trigger = show('half'); $('#studentHistoryDetailsBody [data-action="student-reschedule"]').click();
  assert(!$('#studentHistoryDetailsDialog').open); assert($('#studentChangeDialog').open);
  $('[data-student-close="studentChangeDialog"]').click(); assert.equal(doc.activeElement, trigger);
  trigger = show('half'); $('#studentHistoryDetailsBody [data-action="student-negotiate"]').click();
  assert(!$('#studentHistoryDetailsDialog').open); assert($('#studentRequestDialog').open); assert.equal($('#studentRequestBookingId').value, 'half');
  $('[data-student-close="studentRequestDialog"]').click(); assert.equal(doc.activeElement, trigger);
  show('cancellable'); const count = page.posts.length; w.experienceProjectionActor = 'other-student';
  $('#studentHistoryDetailsBody [data-action="cancel-student-booking"]').click(); assert.equal(page.posts.length, count); assert(!$('#studentHistoryDetailsDialog').open); delete w.experienceProjectionActor;
  // Inside the coach's cancellation window the student is told why instead of being offered a doomed cancel.
  show('half'); const blockedPosts = page.posts.length;
  assert.equal(doc.querySelector('#studentHistoryDetailsBody [data-action="cancel-student-booking"]'), null);
  assert.match($('#studentHistoryDetailsBody .student-cancel-note').textContent, /不能自助取消/);
  assert.equal(page.posts.length, blockedPosts); $('#studentHistoryDetailsDialog').dispatchEvent(new w.Event('cancel', { cancelable: true }));
  assert.equal($('[data-history-details="half"]').dataset.bookingStatus, 'upcoming');
  await api.studentCommands.refresh();
  const beforeCancellation = page.posts.length;
  show('cancellable'); $('#studentHistoryDetailsBody [data-action="cancel-student-booking"]').click();
  assert.match(await answerConfirmDialogAndSettle(doc), /确定要取消/);
  await waitFor(() => !api.studentCommands.read().busy, 'Original cancellation command must settle.');
  assert.equal(page.posts.length, beforeCancellation + 1, 'One detail action delegates exactly one existing command.');
  assert.equal(page.posts.at(-1).command.type, 'cancel-booking'); assert.equal(page.posts.at(-1).command.payload.bookingId, 'cancellable');
  assert.equal(api.studentCommands.read().confirmed?.ok, true, JSON.stringify(api.studentCommands.read()));
  assert.equal($('[data-history-details="cancellable"]').dataset.bookingStatus, 'cancelled');
  const calendarIds = allRows(); $('[data-history-view="list"]').click(); assert.deepEqual(allRows(), calendarIds);
  $('#studentHistoryStatus').value = 'cancelled'; $('#studentHistoryStatus').dispatchEvent(new w.Event('change', { bubbles: true })); const cancelled = allRows();
  $('[data-history-view="calendar"]').click(); assert.deepEqual(allRows(), cancelled);
  for (const id of cancelled) { show(id); assert.equal($('#studentHistoryDetailsBody').querySelectorAll('[data-action]').length, 0); $('[data-history-close]').click(); }
  // Real offers keep their individual start and source/lesson choices in the existing chooser.
  confirmStudentDate(doc, '2035-01-08');
  await waitFor(() => !!doc.querySelector('#studentSlots [data-start="09:05"]'), 'Actual future offers must load.');
  const offerButtons = [...doc.querySelectorAll('#studentSlots [data-action="choose-time"]')];
  assert(offerButtons.some(button => button.dataset.start === '09:05')); assert(offerButtons.some(button => button.dataset.start === '09:15'));
  const labels = [...doc.querySelectorAll('#studentSlots .calendar-time')].map(node => node.textContent);
  const minutes = labels.map(value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3)));
  assert(minutes.every((value, i) => !i || value - minutes[i - 1] === 15));
  const early = offerButtons.find(button => button.dataset.start === '09:05'); early.focus(); early.click(); assert($('#studentSlotOptionsDialog').open);
  const choice = $('#studentSlotOptionsList [data-action="book"]'); assert(choice.textContent.includes('09:05')); assert(choice.dataset.lessonId); assert(early.dataset.ids.split(',').includes(choice.dataset.id));
  $('#closeStudentSlotOptions').click(); assert.equal(doc.activeElement, early);
  const weekOffers = offerButtons.flatMap(button => button.dataset.ids.split(',').map(id => `${button.dataset.start}|${id}`)).sort();
  $('[data-view-mode="day"]').click();
  const dayOffers = [...new Set([...doc.querySelectorAll('#studentDayAvailability [data-action="book"]')].map(button => `${button.dataset.start}|${button.dataset.id}`))].sort();
  assert.deepEqual(dayOffers, weekOffers, 'Day direct lesson choices and week overview preserve every real start and original source ID.');
  const dayTimes = [...doc.querySelectorAll('#studentDayAvailability .calendar-time')].map(node => Number(node.textContent.slice(0, 2)) * 60 + Number(node.textContent.slice(3)));
  assert(dayTimes.every((value, i) => !i || value - dayTimes[i - 1] === 15));
  $('[data-view-mode="week"]').click();
  assert($('[data-history-view="calendar"]').classList.contains('active'));
  assert.equal($('[data-history-view="calendar"]').getAttribute('aria-pressed'), 'true', 'Offer calendar day/week rendering must not overwrite history view selection.');
  const owner = api.initializeStudentApp(); owner.destroy(); api.initializeStudentApp();
  let opens = 0; $('#studentHistoryDetailsDialog').addEventListener('student-dialog-open', () => opens++);
  $('[data-history-view="calendar"]').click(); show('cancellable'); assert.equal(opens, 1, 'Remount releases old delegated listeners.'); $('[data-history-close]').click(); assert.equal(doc.querySelectorAll('dialog[open]').length, 0);
} finally { page.close(); }
const stylesheet = cssTree.parse(fs.readFileSync('css/student-product.css', 'utf8'));
const declarations = (selector, sheet = stylesheet) => {
  const result = {};
  cssTree.walk(sheet, { visit: 'Rule', enter(rule) { if (cssTree.generate(rule.prelude) === selector) rule.block.children.forEach(item => { if (item.type === 'Declaration') result[item.property] = cssTree.generate(item.value); }); } });
  return result;
};
const sharedPalette = cssTree.parse(fs.readFileSync('css/design-system.css', 'utf8'));
for (const level of ['low', 'medium', 'high']) {
  assert.equal(declarations(`body[data-page="student"] .student-time-option.availability-${level}`).background, declarations(`:where(.student-calendar-cell.availability-${level},.student-availability-swatch.${level})`, sharedPalette).background, 'Moved button states must retain the existing olive palette.');
}
const scale = declarations('body[data-page="student"] :is(.student-booking-calendar,.student-day-calendar)');
assert.equal(scale['grid-auto-rows'], '50px'); assert.equal(scale['grid-template-rows'], '60px');
// Both cells/time share the same rule; use its full compound selector.
const fixed = declarations('body[data-page="student"] :is(.student-booking-calendar,.student-day-calendar)>:is(.calendar-cell,.calendar-time)');
assert.equal(fixed.height, '50px'); assert.equal(fixed['min-height'], '0'); assert.equal(fixed.overflow, 'hidden');
const event = declarations('body[data-page="student"] .student-history-event');
assert.equal(event['min-height'], '0'); assert.equal(event.height, '100%'); assert.equal(event.overflow, 'hidden');
assert.equal(declarations('body[data-page="student"] .student-history-calendar').overflow, 'auto', 'Late events remain reachable through internal calendar scrolling.');
console.log('Student calendar timeline PASS: fixed scales, exact 15/30/nonround/24:00 spans, cancelled+active overlap lanes, identical rows/filters, real original detail actions, Escape/focus/remount/actor isolation, uniform offer ticks and actual 09:05/09:15 choices. DOM/style contracts; Chrome geometry belongs to parent.');
