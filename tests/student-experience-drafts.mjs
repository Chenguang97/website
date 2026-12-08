import assert from 'node:assert/strict';
import { freshStudentExperience, waitFor } from './fixtures/student-experience.mjs';
const page = await freshStudentExperience();
try {
  const { $, w, api } = page, port = w.experienceWorkflowPort;
  assert.equal(typeof port.hasUnsavedChanges, 'function'); assert.equal(port.hasUnsavedChanges(), false);
  $('#studentSpecialRequests').open = true; $('[data-action="new-student-request"]').click();
  assert.equal(port.hasUnsavedChanges(), false, 'Opening an untouched form is not a second draft.');
  $('#studentRequestMessage').value = 'Keep unsent native text';
  const before = $('#studentRequestForm').innerHTML;
  assert.equal(port.hasUnsavedChanges(), true); assert.equal(port.hasUnsavedChanges(), true); assert.equal($('#studentRequestForm').innerHTML, before, 'Readonly guard must not alter DOM/state or submit.');
  page.fill(); page.submit(); await waitFor(() => !api.studentCommands.read().busy && !$('#studentRequestDialog').open, 'Request must save.');
  assert.equal(port.hasUnsavedChanges(), false);
  const message = $('form[data-student-request-message] textarea'); message.value = 'Unsent discussion';
  assert.equal(port.hasUnsavedChanges(), true);
  message.focus(); message.setSelectionRange(2, 7);
  const raw = 'Unsent message survives refresh'; message.value = raw; message.setSelectionRange(2, 7);
  await api.studentCommands.refresh();
  const restored = $('form[data-student-request-message] textarea');
  assert.equal(restored.value, raw, 'Raw native value without input/change must survive actual refresh.');
  assert.equal(w.document.activeElement, restored); assert.equal(restored.selectionStart, 2); assert.equal(restored.selectionEnd, 7);
  assert.equal(port.hasUnsavedChanges(), true);
  // Rendering alone must not commit a raw DOM edit into the single draft owner.
  restored.value = 'Raw value not yet captured'; port.render();
  assert.equal($('form[data-student-request-message] textarea').value, raw);
  // Reusing even the same request ID across actors must never transfer a draft.
  $('form[data-student-request-message] textarea').value = 'Private actor A text';
  w.experienceProjectionActor = 'other-student'; port.captureDrafts(); port.render();
  assert.equal($('form[data-student-request-message] textarea').value, '');
  $('form[data-student-request-message] textarea').value = 'Private actor B text';
  port.captureDrafts(); port.render();
  assert.equal($('form[data-student-request-message] textarea').value, '', 'Old actor controller must stay unable to capture after repeated projection callbacks.');
  delete w.experienceProjectionActor; port.render();
  assert.equal($('form[data-student-request-message] textarea').value, '', 'Returning actor cannot recover another actor’s DOM text.');
  const current = $('form[data-student-request-message] textarea'); current.value = raw;
  current.form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await waitFor(() => !api.studentCommands.read().busy, 'Message must settle.');
  assert.equal(port.hasUnsavedChanges(), false);
  $('[data-action="new-student-request"]').click(); $('#studentRequestMessage').value = 'Survives same DOM rebuild';
  api.initializeStudentApp().destroy(); api.initializeStudentApp();
  assert.equal(w.experienceWorkflowPort.hasUnsavedChanges(), true); assert.equal($('#studentRequestMessage').value, 'Survives same DOM rebuild');
} finally { page.close(); }
console.log('Student workflow draft guard PASS: actual native form baseline, readonly/no duplicate owner, successful request/message clears unsent state, message draft and same-DOM remount preserve later edits.');
