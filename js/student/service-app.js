import { loginDestination, bookingContext } from "../service/navigation.js";
import { selectStudentServiceElements } from "../dom/student-service-elements.js";
import { loadStudentCalendarWindow } from "./calendar-controller.js";
import { initializeTimePickers } from "../ui/time-picker.js";
import { productClient } from '../service/runtime.js';
import { studentCommands } from './remote-actions.js';
import { studentAvailability } from './service-data.js';
import { mountStudentAccount } from './account.js';
import { mountStudentWorkflows } from './workflows.js';
import { renderStudentRequestFeedback } from './request-workspace-view.mjs';
import { bindStudentDialogs } from './dialogs.js';
import { refreshStudentFilterCatalog } from './filter-controls.js';

export function mountStudentService(scope, { renderPage, renderSlots }, root = document) {
  const elements = selectStudentServiceElements(root);
  const toolbar = elements.studentServiceToolbar; toolbar.hidden = false;
  elements.studentServiceRecords.hidden = !productClient.readSession()?.user;
  if (!productClient.readSession()?.user) for (const button of root.querySelectorAll('[data-action="subscribe-opening"], [data-action="send-multi-coach-request"]')) { button.disabled = true; button.title = '登录后可保存候补和商议'; }
  const account = mountStudentAccount(scope, root);
  const workflows = productClient.readSession()?.user ? mountStudentWorkflows(scope, root) : null;
  bindStudentDialogs(scope, root);
  const times = initializeTimePickers(root);
  scope.add(() => times.destroy());
  scope.add(studentAvailability.mount(() => renderSlots()));
  function projected() {
    workflows?.captureDrafts?.();
    refreshStudentFilterCatalog();
    void loadStudentCalendarWindow();
    renderPage(); account.receive(); workflows?.render();
  }
  function changed() {
    const state = studentCommands.read();
    elements.studentServiceMessage.textContent = state.message;
    const requestFeedback = root.querySelector('#studentRequestFeedback');
    if (requestFeedback) requestFeedback.innerHTML = renderStudentRequestFeedback(state);
    if (state.last?.operation?.command.type === "save-student-profile") elements.studentAccountMessage.textContent = state.message;
    const invalidIdentity = !state.identityCurrent || productClient.readContext().reloadRequired;
    if (invalidIdentity) {
      for (const panel of root.querySelectorAll('.student-tab-panel')) { panel.hidden = true; panel.inert = true; }
      for (const dialog of root.querySelectorAll('dialog[open]')) dialog.close();
    }
    toolbar.setAttribute('aria-busy', String(state.busy));
    toolbar.querySelector('[data-student-service="retry"]').hidden = state.last?.committed !== 'unknown' || !state.last?.operation;
    toolbar.querySelector('[data-student-service="undo"]').disabled = state.blocked || !state.canUndo;
    toolbar.querySelector('[data-student-service="undo"]').hidden = !state.canUndo;
    toolbar.querySelector('[data-student-service="refresh"]').disabled = state.busy || invalidIdentity;
    toolbar.querySelector('[data-student-service="retry"]').disabled = state.busy;
    toolbar.querySelector('[data-student-service="reload"]').hidden = !state.last?.reload && !invalidIdentity;
    for (const button of root.querySelectorAll('dialog button[type="submit"], #studentAccountSave, #studentServiceRecords button[data-action], #studentServiceRecords form button[type="submit"]')) button.disabled = !productClient.readSession()?.user || state.blocked || button.dataset.versionAccepted === 'true';
    // The feedback stays reachable while a modal dialog is open.
    for (const dialog of root.querySelectorAll('dialog[open]')) {
      let feedback = dialog.querySelector('[data-student-operation-feedback]');
      if (!feedback) { feedback = root.createElement('p'); feedback.dataset.studentOperationFeedback = ''; feedback.setAttribute('role', 'status'); dialog.querySelector('.dialog-heading')?.after(feedback); }
      feedback.hidden = !state.message || (!state.busy && !state.last && !invalidIdentity);
      feedback.replaceChildren(root.createTextNode(state.message));
      for (const [action, label, show] of [['refresh', '刷新与同步', !!state.last && !state.busy], ['retry', '重试原请求', state.last?.committed === 'unknown' && !!state.last?.operation], ['reload', '重新验证登录', !!state.last?.reload || !!productClient.readContext().reloadRequired]]) {
        if (!show) continue;
        const button = root.createElement('button'); button.type = 'button'; button.className = 'ghost-button'; button.dataset.studentService = action; button.textContent = label; button.disabled = state.busy; feedback.append(button);
      }
    }
  }
  scope.add(studentCommands.mount({ changed, projected }));
  scope.listen(root, 'student-dialog-open', changed);
  scope.listen(root, 'click', (event) => {
    const button = event.target.closest('[data-student-service]'); if (!button) return;
    if (button.dataset.studentService === 'retry') void studentCommands.retry();
    if (button.dataset.studentService === 'refresh' && !studentCommands.read().busy) { studentAvailability.invalidate(); void studentCommands.refresh().then(receipt => { if (!receipt.ok || receipt.applied === false) renderSlots(); }); }
    if (button.dataset.studentService === 'undo') void studentCommands.undo();
    if (button.dataset.studentService === 'reload') {
      if (!productClient.readSession()?.user) {
        const url = new URL(loginDestination('student', location), location.href), coach = bookingContext(location.search);
        if (coach) url.searchParams.set('coach', coach);
        location.assign(url.href);
      } else location.reload();
    }
  });
  return { projected, beforeLogout() {
    const pendingMessage = [...root.querySelectorAll('form[data-student-request-message] textarea[name="message"], dialog[open] #studentRequestMessage')]
      .some(field => field.value.length > 0);
    if (!account.hasUnsavedChanges() && !workflows?.hasUnsavedChanges?.() && !pendingMessage) return true;
    return root.defaultView.confirm('你有尚未保存的资料或未发送的消息，确定要放弃并退出当前账号吗？');
  } };

}
