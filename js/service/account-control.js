import { createControlScope } from '../ui/control-lifecycle.js';
import { createNonModalLayer } from '../ui/non-modal-layer.js';
import { positionAnchoredLayer } from '../ui/anchored-position.js';
import { roleLabel } from './navigation.js';

export function createAccountIdentity(documentRoot, user) {
  const fragment = documentRoot.createDocumentFragment();
  for (const [key, value] of [['name', user.name || ''], ['email', user.email || ''], ['role', roleLabel(user.role)]]) {
    const line = documentRoot.createElement('p'); line.dataset.authIdentityField = key;
    line.textContent = value; line.style.margin = '0'; fragment.append(line);
  }
  return fragment;
}
let sequence = 0;
const mounted = new WeakMap();

// Owns presentation, native focus and dismissal only. Session commands/guards
// stay with startup; this leaf never imports client, role state or storage.
export function mountAccountControl({ host, user, endSession }) {
  if (mounted.has(host)) return mounted.get(host);
  const document = host.ownerDocument, scope = createControlScope();
  let active = true, busy = false;
  const root = document.createElement('div'); root.className = 'account-control'; root.dataset.accountControl = ''; root.setAttribute('aria-busy', 'false');
  const trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'account-control-trigger'; trigger.dataset.accountTrigger = '';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', `当前账号：${user.name || user.email || '账号'}，${roleLabel(user.role)}，查看账号操作`);
  const name = document.createElement('span'); name.className = 'account-control-name'; name.textContent = user.name || user.email || '当前账号';
  const role = document.createElement('span'); role.className = 'account-control-role'; role.textContent = roleLabel(user.role);
  const chevron = document.createElement('span'); chevron.className = 'account-control-chevron'; chevron.setAttribute('aria-hidden', 'true');
  trigger.append(name, role, chevron);
  const panel = document.createElement('section'); panel.className = 'account-control-panel'; panel.dataset.accountPanel = ''; panel.hidden = true;
  panel.id = `account-control-panel-${++sequence}`; panel.setAttribute('aria-label', '当前账号和登录操作');
  trigger.setAttribute('aria-controls', panel.id);
  const identity = document.createElement('div'); identity.className = 'account-control-identity'; identity.dataset.authIdentity = '';
  identity.append(createAccountIdentity(document, user));
  const logout = document.createElement('button'); logout.type = 'button'; logout.className = 'account-control-action'; logout.dataset.authLogout = ''; logout.textContent = '退出登录';
  const switchAccount = document.createElement('button'); switchAccount.type = 'button'; switchAccount.className = 'account-control-action'; switchAccount.dataset.authSwitch = ''; switchAccount.textContent = '切换账号（重新登录）';
  const feedback = document.createElement('p'); feedback.className = 'account-control-feedback'; feedback.dataset.authSwitchMessage = ''; feedback.hidden = true; feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
  panel.append(identity, logout, switchAccount, feedback); root.append(trigger, panel); host.append(root);
  const layer = createNonModalLayer({ element: panel, anchors: [trigger], group: 'account',
    position: () => positionAnchoredLayer({ anchor: trigger, panel }),
    onOpen() { panel.hidden = false; trigger.setAttribute('aria-expanded', 'true'); },
    onClose() { panel.hidden = true; trigger.setAttribute('aria-expanded', 'false'); },
  });
  scope.add(() => layer.destroy());
  scope.listen(trigger, 'click', () => { if (layer.isOpen) layer.close(); else layer.open(); });
  scope.listen(trigger, 'keydown', event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault(); layer.open(); if (!busy) logout.focus();
  });
  scope.listen(panel, 'keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || busy) return;
    const buttons = [logout, switchAccount], index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    buttons[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
  });
  async function run(action) {
    if (!active || busy) return;
    busy = true; logout.disabled = true; switchAccount.disabled = true; root.setAttribute('aria-busy', 'true');
    feedback.hidden = false; feedback.dataset.tone = 'pending'; feedback.textContent = action === 'switch' ? '正在退出当前账号…' : '正在退出登录…';
    try {
      const receipt = await endSession(action);
      if (!active) return;
      if (receipt?.cancelled) { feedback.textContent = ''; feedback.hidden = true; }
      else if (!receipt?.ok) { feedback.dataset.tone = 'error'; feedback.textContent = receipt?.message || '退出未完成，请重试。'; layer.open(); }
    } catch (error) {
      if (active) { feedback.dataset.tone = 'error'; feedback.textContent = error.message || '退出未完成，请重试。'; layer.open(); }
    } finally {
      if (active) { busy = false; logout.disabled = false; switchAccount.disabled = false; root.setAttribute('aria-busy', 'false'); }
    }
  }
  scope.listen(logout, 'click', () => { void run('logout'); });
  scope.listen(switchAccount, 'click', () => { void run('switch'); });
  const controller = { destroy() {
    if (!active) return; active = false; scope.destroy(); root.remove(); mounted.delete(host);
  } };
  mounted.set(host, controller); return controller;
}
