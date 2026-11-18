// Each student dialog retains its opener. No global keyboard capture or coach DOM.
const openers = new WeakMap();
export function openStudentDialog(dialog) {
  if (!dialog) return;
  openers.set(dialog, document.activeElement);
  if (!dialog.open) dialog.showModal();
  (dialog.querySelector('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea') || dialog.querySelector('button'))?.focus();
  dialog.dispatchEvent(new CustomEvent('student-dialog-open', { bubbles: true }));
}
export function closeStudentDialog(dialog) {
  dialog?.close();
}
export function bindStudentDialogs(scope, root) {
  scope.listen(root, 'click', (event) => {
    const button = event.target.closest('[data-student-close]');
    if (button) closeStudentDialog(root.querySelector(`#${button.dataset.studentClose}`));
  });
  for (const dialog of root.querySelectorAll('dialog')) {
    if (!dialog.id.startsWith('student') && dialog.id !== 'bookingDialog') continue;
    scope.listen(dialog, 'close', () => { const opener = openers.get(dialog); if (opener?.isConnected) opener.focus(); else root.querySelector('.student-view-mode-button.active, .student-page-tab.active')?.focus(); });
  }
}
