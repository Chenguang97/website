import assert from 'node:assert/strict';

// jsdom has no modal dialog support; give it the minimum the shared
// confirmation dialog (js/ui/confirm-dialog.js) relies on.
export function installDialogSupport(w) {
  const proto = w.HTMLDialogElement.prototype;
  if (typeof proto.showModal !== 'function') proto.showModal = function () { this.open = true; };
  if (typeof proto.close !== 'function') proto.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new w.Event('close')); };
}

export function readConfirmDialog(doc) {
  const dialog = doc.querySelector('[data-confirm-dialog]');
  assert(dialog?.open, 'Confirmation dialog must be open');
  return dialog;
}

// Answers the open confirmation dialog: 'confirm' or 'cancel'. Returns its text.
export function answerConfirmDialog(doc, action = 'confirm') {
  const dialog = readConfirmDialog(doc);
  const text = dialog.textContent;
  dialog.querySelector(`[data-confirm-action="${action}"]`).click();
  assert.equal(doc.querySelector('[data-confirm-dialog]'), null, 'Answered dialog is removed');
  return text;
}

// Some confirmations open after an await (for example a lazily loaded
// module). Waits a few turns for the shared dialog, then returns it.
export async function waitForConfirmDialog(doc) {
  for (let turn = 0; turn < 50 && !doc.querySelector('[data-confirm-dialog]'); turn++) await new Promise(resolve => setTimeout(resolve, 0));
  return readConfirmDialog(doc);
}

// Answers the dialog, then lets the awaiting action continue.
export async function answerConfirmDialogAndSettle(doc, action = 'confirm') {
  await waitForConfirmDialog(doc);
  const text = answerConfirmDialog(doc, action);
  for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setTimeout(resolve, 0));
  return text;
}
