import { initializeServiceOperations } from "./operations.js";
import { productClient } from "./runtime.js";
import { afterAuthPath, loginEntryPath, roleMismatchNotice } from "./navigation.js";
import { createAccountIdentity, mountAccountControl } from "./account-control.js";

// No role/core app module is evaluated until this async source decision completes.
export function startServicePage({ role, load, publicCoachId = null, publicPage = false, documentRoot = document, locationRoot = location, client = productClient, initializeOwner = initializeServiceOperations }) {
  const main = documentRoot.querySelector("main"), originalHidden = main?.hidden, originalDisplay = main?.style.display;
  function hideMain() { if (main) { main.hidden = true; main.style.display = "none"; main.inert = true; } }
  hideMain();
  const gate = documentRoot.createElement("main"); gate.className = "service-gate"; gate.style.cssText = "max-width:36rem;margin:4rem auto;padding:1rem";
  const panel = documentRoot.createElement("section"); panel.className = "auth-panel"; panel.setAttribute("role", "status"); panel.setAttribute("aria-live", "polite");
  const message = documentRoot.createElement("p"), retry = documentRoot.createElement("button");
  message.dataset.authMessage = "";
  retry.type = "button"; retry.className = "primary-button"; retry.textContent = "重试"; retry.hidden = true;
  panel.append(message, retry); gate.append(panel); documentRoot.body.append(gate);
  let running = null, app = null, retired = false, switching = false, accountControl = null;
  function retirePrivateView() {
    retired = true; accountControl?.destroy(); accountControl = null;
    app?.destroy?.(); app = null; hideMain();
    // A fresh document owns the next identity. Never reuse old owner/DOM state.
    message.textContent = "正在重新验证登录状态…";
    documentRoot.body.replaceChildren(gate); panel.replaceChildren(message);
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
      retirePrivateView(); message.textContent = '已退出当前账号，正在返回登录入口…';
      locationRoot.replace(loginEntryPath(role, locationRoot));
      return receipt;
    } finally { switching = false; }
  }
  function accountActions(user, host, { compact = false } = {}) {
    const identity = documentRoot.createElement("section"); identity.dataset.authIdentity = "";
    if (!compact) identity.append(createAccountIdentity(documentRoot, user));
    const continuation = documentRoot.createElement("button"); continuation.type = "button"; continuation.className = "ghost-button";
    continuation.dataset.authContinue = ""; continuation.textContent = "前往对应工作台";
    continuation.addEventListener("click", () => { if (!switching) locationRoot.assign(afterAuthPath(user, locationRoot)); });
    const button = documentRoot.createElement("button"); button.type = "button"; button.className = "ghost-button";
    button.dataset.authLogout = ""; button.textContent = compact ? "退出登录" : "切换账号";
    button.title = user.name || user.email || "退出登录";
    const feedback = documentRoot.createElement("p"); feedback.dataset.authSwitchMessage = ""; feedback.hidden = true; feedback.setAttribute("role", "status");
    button.addEventListener("click", async () => {
      if (switching || retired) return;
      button.disabled = true; continuation.disabled = true;
      try {
        const receipt = await endSession();
        if (!retired && !receipt.ok && !receipt.cancelled) { feedback.textContent = receipt.message; feedback.hidden = false; }
      } catch (error) {
        if (!retired) { feedback.textContent = error.message || '未能确认退出，当前编辑已保留。'; feedback.hidden = false; }
      } finally { if (!retired) { button.disabled = false; continuation.disabled = false; } }
    });
    if (compact) host.append(button, feedback);
    else { identity.append(continuation, button, feedback); host.append(identity); }
  }
  async function run() {
    retry.hidden = true; message.textContent = "正在连接…";
    const session = await client.getSession();
    if (retired) return { ok: false, code: "retired" };
    if (!session.ok) { message.textContent = session.message; retry.hidden = false; return session; }
    const demo = client.readContext().mode === "demo", user = client.readSession()?.user;
    if (!demo) {
      if (!publicPage && role !== "student" && !user) {
        const path = loginEntryPath(role, { ...locationRoot, pathname: locationRoot.pathname, href: locationRoot.href, origin: locationRoot.origin, search: `?next=${encodeURIComponent(`${locationRoot.pathname}${locationRoot.search}`)}` });
        locationRoot.replace(path); return { ok: false, code: "auth-required" };
      }
      if (!publicPage && user && user.role !== role) {
        message.textContent = roleMismatchNotice(user.role, locationRoot).text;
        accountActions(user, panel); return { ok: false, code: "role", user };
      }
      if (!publicPage && user && user.status !== "active" && !(role === "coach" && user.status === "pending")) {
        message.textContent = "账号当前不可使用，请联系管理员。";
        accountActions(user, panel); return { ok: true, pending: true };
      }
      const projection = publicPage && publicCoachId ? await client.getPublicCoachProfile(publicCoachId) : await client.getBootstrap();
      if (retired) return { ok: false, code: "retired" };
      if (!projection.ok) {
        message.textContent = projection.message; retry.hidden = projection.status === 404;
        if (projection.requiresAuth) locationRoot.replace(loginEntryPath(role, locationRoot));
        else if (projection.reload) locationRoot.reload();
        return projection;
      }
      if (!publicPage && role === "coach" && !client.readBootstrap()?.data.coachProfiles?.[user.coachId]) {
        message.textContent = "暂未取得此账号的教练资料，请重试。"; retry.hidden = false; return { ok: false, code: "profile-unavailable" };
      }
    }
    if (!demo && !publicPage) {
      const initialized = await initializeOwner();
      if (!initialized.ok) { message.textContent = initialized.message; retry.hidden = false; return initialized; }
    }
    app = await load();
    if (retired) { app?.destroy?.(); app = null; return { ok: false, code: "retired" }; }
    if (main) { main.hidden = originalHidden; main.style.display = originalDisplay; main.inert = false; }
    gate.remove();
    if (demo) {
      const label = documentRoot.createElement("small"); label.textContent = "本地 demo"; label.dataset.serviceMode = "demo";
      label.style.cssText = "position:fixed;bottom:8px;left:8px;font-size:12px"; documentRoot.body.append(label);
    } else if (client.readContext().publicView) {
      const host = documentRoot.querySelector(".header-actions, .role-page-nav") || main || documentRoot.body;
      const label = documentRoot.createElement("span"); label.dataset.publicView = ""; label.textContent = "公开预览"; host.append(label);
    } else if (user) {
      const host = documentRoot.querySelector(".header-actions, .role-page-nav") || main || documentRoot.body;
      if (user.status === "pending") { const pending = documentRoot.createElement("span"); pending.textContent = "申请待审核 · 可完善资料"; host.append(pending); }
      if (['student', 'coach', 'admin'].includes(role) && !publicPage) {
        const accountHost = documentRoot.querySelector('[data-account-host]') || documentRoot.querySelector('.role-page-nav') || host;
        accountHost.classList.add('account-page-nav');
        accountControl = mountAccountControl({ host: accountHost, user, endSession });
      } else accountActions(user, host, { compact: true });
    }
    return { ok: true, mode: client.readContext().mode };
  }
  function start() {
    if (!running && !retired) running = run().catch(() => { message.textContent = "页面初始化失败，请重试。"; retry.hidden = false; return { ok: false, code: "initialization" }; }).finally(() => { running = null; });
    return running;
  }
  retry.addEventListener("click", start);
  return start();
}
