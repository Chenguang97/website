import { h, Fragment } from '../ui/react.js';
import { renderInto, unmountFrom } from './react-view-lifecycle.js';
import { isStudentRequestDemo, mountStudentDemoRequests } from "./demo-requests.js";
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
import { openConfirmDialog } from '../ui/confirm-dialog.js';

// Request access also mounts in static demo; it never fabricates a session or command.
export function mountStudentRequestAccess(scope, root = document) {
  const access = root.querySelector('#studentRequestAccess');
  if (!access) return;
  const message = root.querySelector('#studentRequestAccessMessage');
  const login = root.querySelector('#studentRequestLogin');
  const service = productClient.readContext().service;
  const authenticated = service && productClient.readSession()?.user?.role === 'student' && !productClient.readContext().publicView;
  access.hidden = authenticated;
  login.hidden = !service || authenticated;
  if (service && !authenticated) message.textContent = '登录学生账户后，可向教练发送请求并查看回复。';
  const link = root.querySelector('#studentRequestServiceLink');
  link.hidden = true; link.removeAttribute('href');
  // Optional launch/deployment configuration, never a student-facing server form.
  const configured = new URL(root.defaultView.location.href).searchParams.get('requestServiceOrigin');
  if (!service && configured) {
    try {
      const origin = new URL(configured);
      if (!['http:', 'https:'].includes(origin.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || origin.origin === root.defaultView.location.origin || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error('origin');
      link.href = new URL('/student/index.html', origin.origin).href; link.hidden = false;
      message.textContent = '本地演示不会发送请求，请在服务版继续。';
    } catch { message.textContent = '本地演示未连接约课服务，请使用服务版发起请求。'; }
  }
  // Local Demo is labelled by a small tag beside the title, not a full-width notice.
  const demo = isStudentRequestDemo(), demoTag = root.querySelector('#studentRequestDemoTag');
  if (demoTag) demoTag.hidden = !demo;
  if (demo) {
    access.hidden = true;
    mountStudentDemoRequests(scope, root);
  }
}

export function mountStudentService(scope, { renderPage, renderSlots }, root = document) {
  const feedbackHosts = new Set();
  scope.add(() => { for (const node of feedbackHosts) { if (unmountFrom(node) !== false) node.remove(); } });
  scope.add(() => { const node = root.querySelector('#studentRequestFeedback'); if (node) unmountFrom(node); });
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
    account.syncCommandState(state);
    elements.studentServiceMessage.textContent = state.message;
    const requestFeedback = root.querySelector('#studentRequestFeedback');
    if (requestFeedback) renderInto(requestFeedback, renderStudentRequestFeedback(state));
    account.receiveCommandFeedback(state);
    const invalidIdentity = !state.identityCurrent || productClient.readContext().reloadRequired;
    if (invalidIdentity) {
      for (const panel of root.querySelectorAll('.student-tab-panel')) { panel.hidden = true; panel.inert = true; }
      for (const dialog of root.querySelectorAll('dialog[open]')) dialog.close();
    }
    toolbar.setAttribute('aria-busy', String(state.busy));
    root.querySelectorAll('[data-request-refresh]').forEach(button => { button.disabled = state.busy || invalidIdentity; });
    toolbar.querySelector('[data-student-service="retry"]').hidden = state.last?.committed !== 'unknown' || !state.last?.operation;
    toolbar.querySelector('[data-student-service="undo"]').disabled = state.blocked || !state.canUndo;
    toolbar.querySelector('[data-student-service="undo"]').hidden = !state.canUndo;
    toolbar.querySelector('[data-student-service="refresh"]').disabled = state.busy || invalidIdentity;
    toolbar.querySelector('[data-student-service="retry"]').disabled = state.busy;
    toolbar.querySelector('[data-student-service="reload"]').hidden = !state.last?.reload && !invalidIdentity;
    for (const button of root.querySelectorAll('dialog button[type="submit"], #studentServiceRecords button[data-action], #studentServiceRecords form button[type="submit"]')) button.disabled = !productClient.readSession()?.user || state.blocked || button.dataset.versionAccepted === 'true' || button.dataset.requestIneligible === 'true';
    // The feedback stays reachable while a modal dialog is open.
    for (const dialog of root.querySelectorAll('dialog[open]')) {
      let feedback = dialog.querySelector('[data-student-operation-feedback]');
      if (!feedback) { feedback = root.createElement('p'); feedback.dataset.studentOperationFeedback = ''; feedback.setAttribute('role', 'status'); dialog.querySelector('.dialog-heading')?.after(feedback); feedbackHosts.add(feedback); }
      feedback.hidden = !state.message || (!state.busy && !state.last && !invalidIdentity);
      renderInto(feedback, h(Fragment, null, state.message, ...[['refresh', '刷新与同步', !!state.last && !state.busy], ['retry', '重试原请求', state.last?.committed === 'unknown' && !!state.last?.operation], ['reload', '重新验证登录', !!state.last?.reload || !!productClient.readContext().reloadRequired]].filter(([, , show]) => show).map(([action, label]) => h('button', { key: action, type: 'button', className: 'ghost-button', 'data-student-service': action, disabled: state.busy }, label))));
    }
  }
  scope.add(studentCommands.mount({ changed, projected }));
  scope.listen(root, 'student-dialog-open', () => { studentCommands.dismissRejection(); changed(); });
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
    return openConfirmDialog({
      title: '放弃更改并退出？',
      message: '你有尚未保存的资料或未发送的消息，确定要放弃并退出当前账号吗？',
      cancelLabel: '继续编辑',
      confirmLabel: '放弃并退出',
      danger: true,
      doc: root.ownerDocument || root,
    });
  } };

}
