import assert from 'node:assert/strict';
import { freshStudentExperience, setup, waitFor } from './fixtures/student-experience.mjs';

// Regression checks for the 2026-12-17 student-side bug sweep (real student entry + domain service).
const booking = (id, date, extra = {}) => ({ id, coachId: 'coach1', date, start: '09:00', end: '09:30', location: 'Zoom', booked: true, studentUserId: 's1', student: { name: 'One', note: '' }, lessonId: 'l30', lessonName: 'Lesson30', lessonDuration: 30, lessonPrice: 60, status: 'Booked', ...extra });
const page = await freshStudentExperience({ fixture: setup({ slots: [booking('this-week', '2035-01-03', { student: { name: 'Kid', note: '' } }), booking('later', '2035-01-16')] }), outcomes: [undefined, undefined, '409'] });
try {
  const { $, api, doc, w, posts } = page; w.confirm = () => true;

  // A wrong input (server 422) must not lock every later submission.
  await api.studentCommands.run('waitlist-subscribe', { coachId: 'coach1', date: '2030-01-01', start: '10:00', end: '11:00' });
  assert.equal(api.studentCommands.read().last?.rejected, true);
  assert.equal(api.studentCommands.read().blocked, false, 'Validation rejection leaves the student free to correct and resubmit.');
  assert.match($('#studentServiceMessage').textContent, /请修改后重新提交/);
  // Opening another dialog drops the stale rejection instead of showing it there.
  $('[data-action="subscribe-opening"]').click(); await waitFor(() => $('#studentWaitlistDialog').open, 'Waitlist dialog opens.');
  assert.equal(api.studentCommands.read().last, null); assert.equal($('#studentServiceMessage').textContent, '');
  // Waitlist dates start today, and the server's "waiting" status reads as 候补中.
  assert.equal($('#studentWaitlistDate').min, '2035-01-01');
  await api.studentCommands.run('waitlist-subscribe', { coachId: 'coach1', date: '2035-01-08', start: '10:00', end: '11:00' });
  await waitFor(() => $('#studentWaitlists').textContent.includes('候补中'), 'Saved waitlist shows 候补中.');
  $('[data-student-close="studentWaitlistDialog"]').click();
  // A real conflict still requires a sync before the next write.
  await api.studentCommands.run('waitlist-subscribe', { coachId: 'coach1', date: '2035-01-09', start: '10:00', end: '11:00' });
  assert.equal(api.studentCommands.read().blocked, true, 'Revision conflicts keep the sync requirement.');
  await api.studentCommands.refresh(); assert.equal(api.studentCommands.read().blocked, false);

  // A settled notice from another surface never leaks into a newly opened dialog.
  await api.studentCommands.run('save-student-profile', { profileVersion: api.readConfirmedServiceProjection()?.data.studentProfile?.version ?? 0, patch: { safetyNote: 'sweep' } });
  if (api.studentCommands.read().message === '已保存。') {
    $('[data-action="modify-student-booking"][data-id="this-week"]').click();
    assert.equal($('#studentServiceMessage').textContent, ''); const feedback = doc.querySelector('#bookingDialog [data-student-operation-feedback]');
    assert(!feedback || feedback.hidden || !feedback.textContent.includes('已保存'), 'Stale 已保存 must not show in the modify dialog.');
    $('#closeDialog').click();
  } else assert.fail(`profile save did not settle: ${api.studentCommands.read().message}`);


  // My bookings: the week list says when later weeks still hold upcoming lessons.
  $('[data-student-panel="studentBookingsPanel"]').click();
  assert.equal($('#studentHistorySummary').textContent, '本周 1 条预约'); assert.match($('#studentHistoryLater').textContent, /之后几周还有 1 条未结束预约/);

  // Booking for someone else: blank names are stopped locally; switching away from self clears the own name.
  const before = posts.length;
  $('[data-action="modify-student-booking"][data-id="this-week"]').click(); assert($('#bookingDialog').open);
  assert.equal($('#bookingForSelf').checked, false);
  $('#studentName').value = '   ';
  $('#bookingForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(posts.length, before, 'Whitespace-only attendee never reaches the server.');
  assert.match($('#studentName').validationMessage, /请填写上课学生姓名/);
  $('#studentName').dispatchEvent(new w.Event('input', { bubbles: true })); assert.equal($('#studentName').validationMessage, '');
  assert.equal($('#studentName').maxLength, 100); assert.equal($('#studentNote').maxLength, 2000);
  $('#bookingForSelf').checked = true; $('#bookingForSelf').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal($('#studentName').value, 'One');
  $('#bookingForSelf').checked = false; $('#bookingForSelf').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal($('#studentName').value, '', 'Booking for someone else starts with an empty name.');
  $('#closeDialog').click();

  // Account: phone numbers must look like phone numbers; duration preference lists only sold durations.
  $('[data-student-panel="studentAccountPanel"]').click();
  $('[data-account-section="basic"] [data-section-edit]').click();
  const accountPosts = posts.length; $('#studentAccountPhone').value = 'abc';
  $('[data-section-save="basic"]').click();
  assert.equal(posts.length, accountPosts, 'An invalid changed phone number is stopped before saving.');
  assert.match($('#studentAccountPhone').validationMessage, /有效电话号码/);
  $('#studentAccountPhone').value = '+1 (480) 555-0198'; $('#studentAccountPhone').dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal($('#studentAccountPhone').validity.valid, true);
  assert.deepEqual([...$('#studentDefaultDuration').options].map(option => option.textContent), ['未设置', '30 分钟', '45 分钟', '60 分钟（目前没有教练提供）']);
  assert(!$('#studentGuardianName').placeholder.includes('必填'), 'Guardian fields are not falsely labelled required.');
  console.log('Student bug sweep PASS: editable rejections no longer lock commands, conflicts still sync, waitlist min/label, later-week hint, attendee validation/self toggle, phone pattern, sold durations.');
} finally { page.close(); }
