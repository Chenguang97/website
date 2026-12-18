import { h, Fragment, renderInto, unmountFrom } from '../ui/react.js';
import { createControlScope } from '../ui/control-lifecycle.js';
import { createNonModalLayer } from '../ui/non-modal-layer.js';
import { positionAnchoredLayer } from '../ui/anchored-position.js';
import { roleLabel } from './navigation.js';

export function AccountIdentity({ user }) {
  return h(Fragment, null, ...[['name', user.name || ''], ['email', user.email || ''], ['role', roleLabel(user.role)]].map(([key, value]) =>
    h('p', { key, 'data-auth-identity-field': key, style: { margin: 0 } }, value)));
}
function AccountControlView({ user, panelId, open, busy, feedback, tone }) {
  return h(Fragment, null,
    h('button', { type: 'button', className: 'account-control-trigger', 'data-account-trigger': '', 'aria-expanded': String(open), 'aria-controls': panelId,
      'aria-label': `当前账号：${user.name || user.email || '账号'}，${roleLabel(user.role)}，查看账号操作` },
      h('span', {className:'account-control-name'}, user.name || user.email || '当前账号'),
      h('span', {className:'account-control-role'}, roleLabel(user.role)), h('span', {className:'account-control-chevron', 'aria-hidden':true})),
    h('section', {id:panelId,className:'account-control-panel','data-account-panel':'',hidden:!open,'aria-label':'当前账号和登录操作'},
      h('div',{className:'account-control-identity','data-auth-identity':''},h(AccountIdentity,{user})),
      h('button',{type:'button',className:'account-control-action','data-auth-logout':'',disabled:busy},'退出登录'),
      h('button',{type:'button',className:'account-control-action','data-auth-switch':'',disabled:busy},'切换账号（重新登录）'),
      h('p',{className:'account-control-feedback','data-auth-switch-message':'',hidden:!feedback,role:'status','aria-live':'polite','data-tone':tone}, feedback)));
}
let sequence = 0;
const mounted = new WeakMap();

// Owns presentation, native focus and dismissal only. Session commands/guards
// stay with startup; this leaf never imports client, role state or storage.
export function mountAccountControl({ host, user, endSession }) {
  if (mounted.has(host)) return mounted.get(host);
  const document = host.ownerDocument, scope = createControlScope();
  let active = true, busy = false, open = false, feedbackText = '', tone;
  const root = document.createElement('div'); root.className = 'account-control'; root.dataset.accountControl = ''; root.setAttribute('aria-busy', 'false');
  const panelId = `account-control-panel-${++sequence}`;
  function paint() {
    root.setAttribute('aria-busy', String(busy));
    renderInto(root, h(AccountControlView, { user, panelId, open, busy, feedback: feedbackText, tone }));
  }
  paint();
  host.append(root);
  const trigger = root.querySelector('[data-account-trigger]'), panel = root.querySelector('[data-account-panel]');
  const logout = root.querySelector('[data-auth-logout]'), switchAccount = root.querySelector('[data-auth-switch]');
  const layer = createNonModalLayer({ element: panel, anchors: [trigger], group: 'account',
    position: () => positionAnchoredLayer({ anchor: trigger, panel }),
    onOpen() { open = true; paint(); },
    onClose() { open = false; paint(); },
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
    busy = true; tone = 'pending'; feedbackText = action === 'switch' ? '正在退出当前账号…' : '正在退出登录…'; paint();
    try {
      const receipt = await endSession(action);
      if (!active) return;
      if (receipt?.cancelled) { feedbackText = ''; paint(); }
      else if (!receipt?.ok) { tone = 'error'; feedbackText = receipt?.message || '退出未完成，请重试。'; paint(); layer.open(); }
    } catch (error) {
      if (active) { tone = 'error'; feedbackText = error.message || '退出未完成，请重试。'; paint(); layer.open(); }
    } finally {
      if (active) { busy = false; paint(); }
    }
  }
  scope.listen(logout, 'click', () => { void run('logout'); });
  scope.listen(switchAccount, 'click', () => { void run('switch'); });
  const controller = { destroy() {
    if (!active) return; active = false; scope.destroy(); unmountFrom(root); root.remove(); mounted.delete(host);
  } };
  mounted.set(host, controller); return controller;
}
