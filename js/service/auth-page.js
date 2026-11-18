import { productClient } from "./runtime.js";
import { afterAuthPath, bookingContext, loginEntryPath, roleLabel, roleMismatchNotice } from "./navigation.js";
const mounted = new WeakMap();

// Shared account presentation, with safe text; navigation remains an explicit action.
export function createAccountIdentity(documentRoot, user) {
  const fragment = documentRoot.createDocumentFragment();
  for (const [key, value] of [["name", user.name || ""], ["email", user.email || ""], ["role", roleLabel(user.role)]]) {
    const line = documentRoot.createElement("p"); line.dataset.authIdentityField = key;
    line.textContent = value; line.style.margin = "0"; fragment.append(line);
  }
  return fragment;
}
export function initializeAuthPage({ role, documentRoot = document, locationRoot = location, client = productClient, navigate = path => locationRoot.assign(path) }) {
  const form = documentRoot.querySelector("[data-auth-form]");
  const existing = mounted.get(form); if (existing) return existing;
  const view = selector => documentRoot.querySelector(selector);
  const message = view("[data-auth-message]"), submit = view("[data-auth-submit]"), toggle = view("[data-auth-register]");
  const name = form.elements.namedItem("name"), email = form.elements.namedItem("email"), password = form.elements.namedItem("password"), remember = form.elements.namedItem("remember");
  const retry = view("[data-auth-retry]"), logout = view("[data-auth-logout]"), continuation = view("[data-auth-continue]");
  const identity = documentRoot.createElement("section"); identity.dataset.authIdentity = ""; identity.hidden = true;
  message.before(identity);
  const mismatch = documentRoot.createElement("a"); mismatch.dataset.authRoleLink = ""; mismatch.hidden = true; message.after(mismatch);
  const cleanups = []; let active = true, busy = false, registering = false, available = false;
  function listen(target, type, handler) { if (!target) return; target.addEventListener(type, handler); cleanups.push(() => target.removeEventListener(type, handler)); }
  function say(text, error = false) { message.textContent = text; message.setAttribute("role", error ? "alert" : "status"); mismatch.hidden = true; mismatch.removeAttribute("href"); }
  function refresh() {
    const user = client.readSession()?.user;
    form.setAttribute("aria-busy", String(busy)); submit.disabled = busy || !available || Boolean(user);
    if (toggle) toggle.disabled = busy || !available || Boolean(user);
    for (const input of [name, email, password, remember]) if (input) input.disabled = busy || Boolean(user);
    submit.textContent = busy ? "处理中…" : registering ? role === "coach" ? "提交教练申请" : "创建学生账号" : "登录";
    identity.hidden = !user; identity.replaceChildren(...(user ? [createAccountIdentity(documentRoot, user)] : []));
    logout.hidden = !user; logout.disabled = busy; logout.textContent = "切换账号";
    continuation.hidden = !user; continuation.disabled = busy; continuation.textContent = "前往对应工作台";
  }
  async function connect() {
    if (busy || !active) return;
    busy = true; retry.hidden = true; say("正在连接账号服务…"); refresh();
    const result = await client.getSession();
    if (!active) return;
    busy = false; available = result.ok && client.readContext().mode === "service";
    documentRoot.querySelectorAll("[data-demo-only]").forEach(node => { node.hidden = available || !result.ok; });
    if (!result.ok) { say(result.message, true); retry.hidden = false; }
    else if (!available) say("本地 demo · 账号服务未连接。");
    else if (client.readSession()?.user) say("当前已登录，请前往对应工作台，或切换账号。");
    else say("请输入邮箱和密码。");
    refresh();
  }
  listen(form, "submit", async event => {
    event.preventDefault(); if (!active || busy || !available || client.readSession()?.user || !form.reportValidity()) return;
    busy = true; say(""); refresh();
    const credentials = { email: email.value.trim(), password: password.value, remember: Boolean(remember?.checked), entryRole: role };
    const result = registering ? await client.register({ name: name.value.trim(), email: credentials.email, password: credentials.password, role }) : await client.login(credentials);
    if (!active) return;
    busy = false; refresh();
    if (!result.ok) {
      if (result.sessionChanged) password.value = "";
      if (result.code === "role-mismatch") {
        const notice = roleMismatchNotice(result.details?.role, locationRoot);
        say(result.sessionChanged ? `${notice.text} 服务已建立其他角色会话，请先核对当前身份或切换账号。` : notice.text, true);
        if (notice.href) { mismatch.href = notice.href; mismatch.textContent = `前往${roleLabel(result.details.role)}入口`; mismatch.hidden = false; }
      } else say(result.message, true);
      return;
    }
    password.value = "";
    const user = client.readSession()?.user;
    if (!user || user.role !== role) { say("服务未确认此入口的登录状态，请重新连接。", true); return; }
    if (user.status === "pending") { say("教练申请已提交，正在等待管理员审核。审核通过前不能发布课程或开放时间。"); return; }
    navigate(afterAuthPath(user, locationRoot));
  });
  listen(toggle, "click", () => {
    if (busy || !available || client.readSession()?.user || !name) return;
    registering = !registering;
    name.closest("label").hidden = !registering; name.required = registering;
    password.autocomplete = registering ? "new-password" : "current-password";
    password.minLength = registering ? 12 : 1;
    toggle.textContent = registering ? "已有账号，返回登录" : role === "coach" ? "申请教练账号" : "创建学生账号";
    toggle.setAttribute("aria-pressed", String(registering)); say(""); refresh();
    (registering ? name : email).focus();
  });
  const visibility = view("[data-auth-visibility]");
  listen(visibility, "click", () => {
    const visible = password.type === "password"; password.type = visible ? "text" : "password";
    visibility.setAttribute("aria-pressed", String(visible)); visibility.setAttribute("aria-label", visible ? "隐藏密码" : "显示密码");
  });
  listen(view("[data-auth-recovery]"), "click", () => say("密码找回邮件尚未接通，未发送任何邮件。请联系站点管理员。"));
  listen(retry, "click", connect);
  listen(continuation, "click", () => { const user = client.readSession()?.user; if (!busy && user) navigate(afterAuthPath(user, locationRoot)); });
  listen(logout, "click", async () => {
    if (busy) return; busy = true; refresh(); const result = await client.logout();
    if (!active) return; busy = false; refresh();
    if (result.ok) { password.value = ""; navigate(loginEntryPath(role, locationRoot)); }
    else say(result.message, true);
  });
  listen(documentRoot.defaultView, "pageshow", event => {
    if (!event.persisted) return;
    form.hidden = true; form.style.display = "none";
    client.destroy(); navigate(loginEntryPath(role, locationRoot));
  });
  listen(documentRoot.defaultView, "pagehide", event => {
    if (!event.persisted) return;
    form.hidden = true; form.style.display = "none";
    identity.replaceChildren(); password.value = ""; email.value = ""; client.destroy();
  });
  const coachId = bookingContext(locationRoot.search);
  if (role === "student" && coachId) {
    const field = documentRoot.createElement("input"); field.type = "hidden"; field.name = "coach"; field.value = coachId; form.append(field);
    for (const link of documentRoot.querySelectorAll('a[href]')) {
      const url = new URL(link.getAttribute("href"), locationRoot.href);
      if (url.origin === locationRoot.origin && /\/student\/(?:login\/)?(?:index.html)?$/.test(url.pathname)) { url.searchParams.set("coach", coachId); link.href = url.href; }
    }
  }
  const controller = { ready: null, destroy() { if (!active) return; active = false; cleanups.splice(0).reverse().forEach(cleanup => cleanup()); identity.remove(); mismatch.remove(); mounted.delete(form); } };
  mounted.set(form, controller); controller.ready = connect(); return controller;
}
