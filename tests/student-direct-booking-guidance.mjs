import assert from 'node:assert/strict';
import { findDirectBookingOffer } from '../js/student/direct-booking-match.mjs';
import { freshStudentExperience, setup, date, waitFor } from './fixtures/student-experience.mjs';

// Pure match rule: every bookable field and the price must equal an open offer.
{
  const offer = { coachId: 'c', date: '2035-01-08', start: '12:00', end: '12:30', location: 'A', lessonId: 'l30', price: 60 };
  const proposal = { coachId: 'c', date: '2035-01-08', start: '12:00', end: '12:30', location: 'A', lessonId: 'l30', price: 60 };
  assert.equal(findDirectBookingOffer([offer], proposal), offer);
  assert.equal(findDirectBookingOffer([offer], { ...proposal, price: 65 }), null, 'a different price is a real negotiation');
  assert.equal(findDirectBookingOffer([offer], { ...proposal, end: '12:45' }), null);
  assert.equal(findDirectBookingOffer([offer], { ...proposal, location: 'B' }), null);
  assert.equal(findDirectBookingOffer([offer], { ...proposal, coachId: 'other' }), null);
  assert.equal(findDirectBookingOffer([], proposal), null);
}

function open(page, { price, message = '' } = {}) {
  const { $, w } = page;
  $('#studentRequestEntry [data-action="new-student-request"]').click();
  $('#studentRequestCoach').value = 'coach2'; $('#studentRequestCoach').dispatchEvent(new w.Event('change', { bubbles: true }));
  $('#studentRequestDate').value = date;
  $('#studentRequestStart').value = '12:00'; $('#studentRequestStart').dispatchEvent(new w.Event('change', { bubbles: true }));
  $('#studentRequestEnd').value = '12:30'; $('#studentRequestLocation').value = 'A';
  if (price !== undefined) $('#studentRequestPrice').value = String(price);
  $('#studentRequestMessage').value = message;
  $('#studentRequestForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
}
const settled = page => waitFor(() => !page.api.studentCommands.read().busy, 'command settles');

// Directly bookable special request with an extra note: prompt, then direct booking prefilled.
{
  const fixture = setup(), page = await freshStudentExperience({ fixture });
  try {
    const { $, posts } = page;
    open(page, { message: '想练习跳跃 <a>' });
    assert.equal(posts.length, 0, 'no special request is sent before the student chooses');
    assert($('#studentDirectBookingDialog').open);
    assert($('#studentDirectBookingSummary').textContent.includes('12:00–12:30'));
    assert.equal($('#studentDirectBookingNote').hidden, false, 'an extra note still prompts and is announced as carried over');
    $('#studentDirectBookingConfirm').click();
    assert.equal($('#studentDirectBookingDialog').open, false);
    assert.equal($('#studentRequestDialog').open, false);
    assert($('#bookingDialog').open);
    assert.equal($('#studentNote').value, '想练习跳跃 <a>');
    assert.equal($('#bookingLocation').value, 'A');
    assert($('#dialogTitle').textContent.includes('$60'));
    $('#bookingForm').dispatchEvent(new page.w.Event('submit', { bubbles: true, cancelable: true }));
    await settled(page);
    assert.equal(posts.length, 1); assert.equal(posts[0].command.type, 'book');
    const data = fixture.store.readWorkspace().data;
    const booking = data.slots.find(slot => slot.booked && slot.studentUserId === 's1' && slot.date === date && slot.start === '12:00');
    assert(booking, 'direct booking created');
    assert.equal(booking.location, 'A');
    assert.equal(booking.student.note, '想练习跳跃 <a>', 'the entered note reaches the booking');
    assert.equal(data.bookingRequests.length, 0, 'no special request created');
    assert.equal($('#studentRequestDialog').open, false, 'a successful direct booking does not reopen the request form');
  } finally { page.close(); }
}

// Continue keeps the special request path; no note means no carry-over hint.
{
  const fixture = setup(), page = await freshStudentExperience({ fixture });
  try {
    const { $, posts } = page;
    open(page);
    assert($('#studentDirectBookingDialog').open);
    assert.equal($('#studentDirectBookingNote').hidden, true);
    $('#studentDirectBookingContinue').click();
    await settled(page);
    assert.equal(posts.length, 1); assert.equal(posts[0].command.type, 'create-request');
    assert.equal(fixture.store.readWorkspace().data.bookingRequests.at(-1).type, 'special-booking');
  } finally { page.close(); }
}

// A different price never prompts and submits the special request directly.
{
  const fixture = setup(), page = await freshStudentExperience({ fixture });
  try {
    const { $, posts } = page;
    open(page, { price: 65, message: 'note' });
    assert.equal($('#studentDirectBookingDialog').open, false);
    assert.equal(posts.length, 1); assert.equal(posts[0].command.type, 'create-request');
    await settled(page);
  } finally { page.close(); }
}

// Cancelling the prefilled confirmation returns to the untouched request form.
{
  const fixture = setup(), page = await freshStudentExperience({ fixture });
  try {
    const { $, posts, w } = page;
    open(page, { message: '保留我的说明' });
    $('#studentDirectBookingConfirm').click();
    assert($('#bookingDialog').open); assert.equal($('#studentRequestDialog').open, false);
    $('#closeDialog').click();
    assert.equal($('#bookingDialog').open, false);
    assert($('#studentRequestDialog').open, 'request form reopens after cancelling the direct booking');
    assert.equal($('#studentRequestCoach').value, 'coach2');
    assert.equal($('#studentRequestDate').value, date);
    assert.equal($('#studentRequestStart').value, '12:00');
    assert.equal($('#studentRequestEnd').value, '12:30');
    assert.equal($('#studentRequestLocation').value, 'A');
    assert.equal($('#studentRequestMessage').value, '保留我的说明');
    assert.equal(posts.length, 0);
    // The reopened form still offers the same choice and can send the special request.
    $('#studentRequestForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    assert($('#studentDirectBookingDialog').open);
    $('#studentDirectBookingContinue').click(); await settled(page);
    assert.equal(posts.length, 1); assert.equal(posts[0].command.type, 'create-request');
    // An ordinary calendar booking later never reopens the request form.
    assert.equal($('#studentRequestDialog').open, false);
  } finally { page.close(); }
}

// A note longer than the booking note limit is flagged before direct booking.
{
  const fixture = setup(), page = await freshStudentExperience({ fixture });
  try {
    const { $, posts, w } = page;
    open(page, { message: 'x'.repeat(2001) });
    assert($('#studentDirectBookingDialog').open);
    assert.equal($('#studentDirectBookingNote').hidden, false);
    assert($('#studentDirectBookingNote').classList.contains('error'));
    assert($('#studentDirectBookingNote').textContent.includes('2001'));
    assert.equal($('#studentDirectBookingConfirm').disabled, true, 'cannot reach the server with an over-long note');
    $('#studentDirectBookingConfirm').click();
    assert.equal($('#bookingDialog').open, false); assert.equal(posts.length, 0);
    $('[data-student-close="studentDirectBookingDialog"]').click();
    assert.equal($('#studentDirectBookingDialog').open, false); assert($('#studentRequestDialog').open, 'back to the form to shorten');
    $('#studentRequestMessage').value = 'x'.repeat(2000);
    $('#studentRequestForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal($('#studentDirectBookingConfirm').disabled, false);
    assert.equal($('#studentDirectBookingNote').classList.contains('error'), false);
    $('#studentDirectBookingConfirm').click();
    assert.equal($('#studentNote').value.length, 2000);
  } finally { page.close(); }
}

console.log('Student direct-booking guidance PASS: pure offer match (price/time/location/coach), prompt before submit, note carried into direct booking, continue keeps special request, different price skips prompt, over-long note blocked before direct booking, cancel returns to the kept form. Real domain + injected transport.');
