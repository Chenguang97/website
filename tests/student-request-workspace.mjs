import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, waitFor } from './fixtures/student-experience.mjs';

const fixture = setup();
for (const coachId of ['coach1', 'coach2']) fixture.command('s1', 'create-request', {
  coachId, proposal: { date, start: '12:00', end: '12:30', location: 'A', lessonId: 'l30', price: 60 },
  message: '<img src=x onerror=alert(1)> 请问可以安排吗？',
});
const [first, second] = fixture.store.readWorkspace().data.bookingRequests;
const facts = JSON.stringify(fixture.store.readWorkspace().data.slots);
const page = await freshStudentExperience({ fixture, outcomes: ['hold', '409'] });
try {
  const { $, doc, api, posts, w } = page;
  const pick = id => $(`[data-student-request-select="${id}"]`).click();
  const reply = () => $('form[data-student-request-message] textarea');
  assert.equal(doc.querySelectorAll('[data-student-request-select]').length, 2);
  assert.equal(doc.querySelectorAll('form[data-student-request-message]').length, 1, 'Only the selected conversation has an editor.');
  assert.equal(doc.querySelector('.student-request-events img'), null);
  assert($('.student-request-events').textContent.includes('<img src=x onerror=alert(1)>'));
  reply().value = 'Draft for first coach';
  pick(second.id); assert.equal(reply().value, '');
  assert.equal(doc.activeElement, $(`[data-student-request-select="${second.id}"]`));
  reply().value = 'Draft for second coach';
  pick(first.id); assert.equal(reply().value, 'Draft for first coach');
  reply().focus(); reply().setSelectionRange(2, 6);
  await api.studentCommands.refresh();
  assert.equal(reply().value, 'Draft for first coach');
  assert.equal(reply().selectionStart, 2); assert.equal(reply().selectionEnd, 6);
  reply().form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => posts.length === 1, 'Message transport starts.');
  assert($('.student-request-reply button').disabled, 'Pending reply cannot be submitted twice.');
  pick(second.id); assert.equal(reply().value, 'Draft for second coach', 'Switching while a send is pending keeps the other draft.');
  page.release(); await waitFor(() => !api.studentCommands.read().busy, 'Pending message settles.');
  pick(first.id); assert.equal(reply().value, '', 'A successful offscreen send clears only its matching draft.');
  assert($('.student-request-events').textContent.includes('Draft for first coach'));
  pick(second.id); reply().form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => !api.studentCommands.read().busy, 'Conflict settles.');
  assert.equal(reply().value, 'Draft for second coach', 'Failed send keeps the draft.');
  assert($('#studentRequestFeedback').textContent.includes('草稿已保留'), 'Recovery feedback appears alongside the discussion.');
  assert($('#studentRequestFeedback [data-student-service="refresh"]'));
  pick(first.id); assert($('[data-action="student-request-propose"]').disabled, 'Re-rendered details preserve recovery blocking.');
  pick(second.id); assert.equal(reply().value, 'Draft for second coach');
  await api.studentCommands.refresh();
  $('[data-action="student-request-propose"]').click();
  assert($('#studentRequestDialog').open, 'Existing proposal dialog remains the editing path.');
  assert.equal($('#studentRequestId').value, second.id);
  assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots), facts, 'Reading and replying never changes reservations.');
  assert.equal(posts.length, 2, 'Selection, refresh and opening an editor send no extra commands.');
} finally { page.close(); }
console.log('Student discussion workspace PASS: one selected conversation, isolated native drafts, refresh/caret, offscreen successful-send cleanup, failure recovery/blocking, safe event text, original proposal dialog and unchanged booking facts. In-process transport.');
