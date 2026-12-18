import { renderInto, unmountFrom } from './react-view-lifecycle.js';
import { studentElements as elements } from '../dom/student-elements.js';
import { readStudentHistoryState } from './history-state.js';
import { readStudentHistoryModel } from './history-query.js';
import { renderStudentHistoryCard } from './history-render.js';
import { handleStudentAction } from './actions.js';
import { openStudentDialog, closeStudentDialog } from './dialogs.js';
import { isStudentService, studentProjection } from './service-data.js';
import { productClient } from '../service/runtime.js';
import { studentCommands } from './remote-actions.js';

// One transient detail view. Business actions still use the existing controllers.
export function mountStudentHistoryDetails(scope) {
  const dialog = elements.studentHistoryDetailsDialog;
  scope.add(() => unmountFrom(elements.studentHistoryDetailsBody));
  let opened = null, opener = null;
  const rowFor = id => readStudentHistoryModel(readStudentHistoryState()).rows.find(row => row.slot.id === id);
  const identity = () => !isStudentService() || (opened?.session === productClient.readSession() && opened?.actor === studentProjection()?.actorId && studentCommands.read().identityCurrent);
  scope.listen(elements.studentOwnBookings, 'click', event => {
    const button = event.target.closest('[data-history-details]'); if (!button) return;
    if (isStudentService() && !studentCommands.read().identityCurrent) return;
    const row = rowFor(button.dataset.historyDetails); if (!row) return;
    opened = { id: row.slot.id, session: productClient.readSession(), actor: studentProjection()?.actorId };
    opener = button;
    renderInto(elements.studentHistoryDetailsBody, renderStudentHistoryCard(row));
    openStudentDialog(dialog);
  });
  scope.listen(dialog, 'click', event => {
    if (event.target.closest('[data-history-close]')) { closeStudentDialog(dialog); return; }
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const row = identity() && rowFor(opened?.id);
    const allowed = row?.editable && (button.dataset.action !== 'cancel-student-booking' || row.cancellable);
    if (!allowed) { event.stopImmediatePropagation(); closeStudentDialog(dialog); return; }
    // Close first: the next existing dialog remembers the calendar event as opener.
    closeStudentDialog(dialog);
    handleStudentAction(event);
    // Service-only reschedule/negotiate continue through their existing root delegation.
  });
  scope.listen(dialog, 'cancel', event => { event.preventDefault(); closeStudentDialog(dialog); });
  scope.listen(dialog, 'close', () => {
    opened = null;
    renderInto(elements.studentHistoryDetailsBody, null);
    // Service dialogs already bind the same opener restoration through bindStudentDialogs.
    if (!isStudentService()) {
      if (opener?.isConnected) opener.focus();
      else elements.studentHistoryControls.querySelector('[data-history-view].active')?.focus();
    }
  });
  scope.add(() => { if (dialog.open) closeStudentDialog(dialog); opened = null; opener = null; });
}
