import { h, Fragment, React, createPortal, flushSync, renderInto, unmountFrom } from '../ui/react.js';
import { initializeServiceOperations } from "./operations.js";
import { productClient } from "./runtime.js";
import { afterAuthPath, loginEntryPath, roleMismatchNotice } from "./navigation.js";
import { AccountIdentity, mountAccountControl } from "./account-control.js";

// No role/core app module is evaluated until this async source decision completes.
export function startServicePage({ role, load, publicCoachId = null, publicPage = false, documentRoot = document, locationRoot = location, client = productClient, initializeOwner = initializeServiceOperations }) {
  const main = documentRoot.querySelector("main"), originalHidden = main?.hidden, originalDisplay = main?.style.display;
  function hideMain() { if (main) { main.hidden = true; main.style.display = "none"; main.inert = true; } }
  hideMain();
  const gate = documentRoot.createElement("main"); gate.className = "service-gate"; gate.style.cssText = "max-width:36rem;margin:4rem auto;padding:1rem";
  let running = null, app = null, retired = false, switching = false, accountControl = null;
  let gateMessage = '', retryVisible = false, gateUser = null;
  const ownedRoots = new Set();
  function paintGate(text = gateMessage, canRetry = retryVisible) {
    gateMessage = text; retryVisible = canRetry;
    renderInto(gate, h('section', {className: 'auth-panel', role: 'status', 'aria-live': 'polite'},
      h('p', {'data-auth-message': ''}, gateMessage),
      !retired && h('button', {type: 'button', className: 'primary-button', hidden: !retryVisible, onClick: start}, '重试'),
      !retired && gateUser && h(SessionActions, {user: gateUser, endSession, locationRoot, isRetired: () => retired, isSwitching: () => switching})));
  }
  paintGate(); documentRoot.body.append(gate);
  function label(host, tag, props, text) {
    const root = documentRoot.createElement('div');
    renderInto(root, createPortal(h(tag, props, text), host)); ownedRoots.add(root);
  }
  function retirePrivateView() {
    retired = true; accountControl?.destroy(); accountControl = null;
    app?.destroy?.(); app = null; hideMain();
    // A fresh document owns the next identity. Never reuse old owner/DOM state.
    for (const node of ownedRoots) unmountFrom(node); ownedRoots.clear();
    paintGate("正在重新验证登录状态…", false);
    documentRoot.body.replaceChildren(gate);
  }
  documentRoot.defaultView?.addEventListener("pageshow", event => {
    if (event.persisted && client.readContext().service) {
      retirePrivateView(); client.destroy();
      locationRoot.reload();
    }
  });
  documentRoot.defaultView?.addEventListener("pagehide", event => {
    if (event.persisted && client.readContext().service) {
      retirePrivateView(); client.destroy();
    }
  });
  async function endSession() {
    if (retired || switching) return { ok: false, cancelled: true };
    switching = true;
    try {
      // Guards inspect raw/owner edits, never discard before server confirmation.
      if (app?.beforeLogout && !await app.beforeLogout()) return { ok: false, cancelled: true };
      const receipt = await client.logout();
      if (retired) return { ok: false, cancelled: true };
      if (!receipt.ok) return receipt;
      retirePrivateView(); paintGate('已退出当前账号，正在返回登录入口…', false);
      locationRoot.replace(loginEntryPath(role, locationRoot));
      return receipt;
    } finally { switching = false; }
  }
  function accountActions(user, host) {
    // Public page compact controls have their own disposable boundary.
    const root = documentRoot.createElement('div');
    renderInto(root, createPortal(h(SessionActions, {user, compact: true, endSession, locationRoot, isRetired: () => retired, isSwitching: () => switching}), host));
    ownedRoots.add(root);
  }
  async function run() {
    gateUser = null; paintGate("正在连接…", false);
    const session = await client.getSession();
    if (retired) return { ok: false, code: "retired" };
    if (!session.ok) { paintGate(session.message, true); return session; }
    const demo = client.readContext().mode === "demo", user = client.readSession()?.user;
    if (!demo) {
      if (!publicPage && role !== "student" && !user) {
        const path = loginEntryPath(role, { ...locationRoot, pathname: locationRoot.pathname, href: locationRoot.href, origin: locationRoot.origin, search: `?next=${encodeURIComponent(`${locationRoot.pathname}${locationRoot.search}`)}` });
        locationRoot.replace(path); return { ok: false, code: "auth-required" };
      }
      if (!publicPage && user && user.role !== role) {
        gateUser = user; paintGate(roleMismatchNotice(user.role, locationRoot).text, false); return { ok: false, code: "role", user };
      }
      if (!publicPage && user && user.status !== "active" && !(role === "coach" && user.status === "pending")) {
        gateUser = user; paintGate("账号当前不可使用，请联系管理员。", false); return { ok: true, pending: true };
      }
      const projection = publicPage && publicCoachId ? await client.getPublicCoachProfile(publicCoachId) : await client.getBootstrap();
      if (retired) return { ok: false, code: "retired" };
      if (!projection.ok) {
        paintGate(projection.message, projection.status !== 404);
        if (projection.requiresAuth) locationRoot.replace(loginEntryPath(role, locationRoot));
        else if (projection.reload) locationRoot.reload();
        return projection;
      }
      if (!publicPage && role === "coach" && !client.readBootstrap()?.data.coachProfiles?.[user.coachId]) {
        paintGate("暂未取得此账号的教练资料，请重试。", true); return { ok: false, code: "profile-unavailable" };
      }
    }
    if (!demo && !publicPage) {
      const initialized = await initializeOwner();
      if (!initialized.ok) { paintGate(initialized.message, true); return initialized; }
    }
    app = await load();
    if (retired) { app?.destroy?.(); app = null; return { ok: false, code: "retired" }; }
    if (main) { main.hidden = originalHidden; main.style.display = originalDisplay; main.inert = false; }
    unmountFrom(gate); gate.remove();
    if (demo) {
      label(documentRoot.body, 'small', {'data-service-mode': 'demo', style: {position:'fixed',bottom:8,left:8,fontSize:12}}, '本地 demo');
    } else if (client.readContext().publicView) {
      const host = documentRoot.querySelector(".header-actions, .role-page-nav") || main || documentRoot.body;
      label(host, 'span', {'data-public-view': ''}, '公开预览');
    } else if (user) {
      const host = documentRoot.querySelector(".header-actions, .role-page-nav") || main || documentRoot.body;
      if (user.status === 'pending') label(host, 'span', {}, '申请待审核 · 可完善资料');
      if (['student', 'coach', 'admin'].includes(role) && !publicPage) {
        const accountHost = documentRoot.querySelector('[data-account-host]') || documentRoot.querySelector('.role-page-nav') || host;
        accountHost.classList.add('account-page-nav');
        accountControl = mountAccountControl({ host: accountHost, user, endSession });
      } else accountActions(user, host, { compact: true });
    }
    return { ok: true, mode: client.readContext().mode };
  }
  function start() {
    if (!running && !retired) running = run().catch(() => { paintGate("页面初始化失败，请重试。", true); return { ok: false, code: "initialization" }; }).finally(() => { running = null; });
    return running;
  }
  return start();
}

// Session commands remain in startup. This component owns only pending/error UI.
function SessionActions({user, compact = false, endSession, locationRoot, isRetired, isSwitching}) {
  const [busy, setBusy] = React.useState(false), [feedback, setFeedback] = React.useState('');
  const active = React.useRef(true);
  React.useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function logout() {
    if (busy || isSwitching() || isRetired()) return;
    flushSync(() => setBusy(true));
    try {
      const receipt = await endSession();
      if (active.current && !isRetired() && !receipt.ok && !receipt.cancelled) setFeedback(receipt.message);
    } catch (error) {
      if (active.current && !isRetired()) setFeedback(error.message || '未能确认退出，当前编辑已保留。');
    } finally { if (active.current && !isRetired()) setBusy(false); }
  }
  const controls = h(Fragment, null,
    !compact && h('button', {type:'button', className:'ghost-button', 'data-auth-continue':'', disabled:busy,
      onClick:() => { if (!isSwitching()) locationRoot.assign(afterAuthPath(user, locationRoot)); }}, '前往对应工作台'),
    h('button', {type:'button', className:'ghost-button', 'data-auth-logout':'', disabled:busy, title:user.name || user.email || '退出登录', onClick:logout}, compact ? '退出登录' : '切换账号'),
    h('p', {'data-auth-switch-message':'', hidden:!feedback, role:'status'}, feedback));
  return compact ? controls : h('section', {'data-auth-identity':''}, h(AccountIdentity,{user}), controls);
}
