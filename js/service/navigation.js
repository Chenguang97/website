const roles = new Set(["student", "coach", "admin"]);
export function mountedBase(locationLike = globalThis.location) {
  const path = locationLike?.pathname || "";
  const match = /^(.*)\/(?:student|coach|admin)\/(?:login\/(?:index\.html)?|index\.html|profile\.html)?$/.exec(path);
  return match ? match[1] : "";
}
export function roleDestination(role, locationLike = globalThis.location) { return `${mountedBase(locationLike)}/${roles.has(role) ? role : "student"}/index.html`; }
export function loginDestination(role, locationLike = globalThis.location) { return `${mountedBase(locationLike)}/${roles.has(role) ? role : "student"}/login/index.html`; }
export function safeNextPath(input, { origin, role, pathname = "", href, fallback = roleDestination(role, { pathname }) }) {
  if (typeof input !== "string" || !input.startsWith("/") || input.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(input)) return fallback;
  try {
    const base = new URL(href || (origin === "null" ? "file:///" : origin));
    const url = new URL(input, base);
    if (url.origin !== base.origin || url.host !== base.host || url.username || url.password) return fallback;
    const allowed = roleDestination(role, { pathname });
    if (url.pathname !== allowed && url.pathname !== allowed.replace("index.html", "")) return fallback;
    url.searchParams.delete("access");
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return fallback; }
}
export function bookingContext(search) {
  const value = new URLSearchParams(search).get("coach");
  return value && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null;
}
export function afterAuthPath(user, locationRoot) {
  const fallback = new URL(roleDestination(user.role, locationRoot), locationRoot.href || (locationRoot.origin === "null" ? "file:///" : locationRoot.origin));
  const coachId = bookingContext(locationRoot.search);
  if (user.role === "student" && coachId) fallback.searchParams.set("coach", coachId);
  return safeNextPath(new URLSearchParams(locationRoot.search).get("next"), { origin: locationRoot.origin, role: user.role, pathname: locationRoot.pathname, href: locationRoot.href, fallback: `${fallback.pathname}${fallback.search}` });
}
export function applyServiceBookingContext(coachId, profiles, page, documentRoot = document, locationRoot = location) {
  if (!coachId) return;
  for (const link of documentRoot.querySelectorAll("a[href]")) {
    const url = new URL(link.getAttribute("href"), locationRoot.href);
    if (url.origin === locationRoot.origin && /\/student\/login\/(?:index.html)?$/.test(url.pathname)) { url.searchParams.set("coach", coachId); link.href = url.href; }
  }
  if (profiles[coachId]) { page.activateStudentPanel("studentBookPanel", false); page.selectCoach(coachId); page.refreshCalendar(); }
}

export const roleLabel = role => ({ student: "学生", coach: "教练", admin: "管理员" })[role] || "未知角色";
export function isPublicTimetable(locationLike = globalThis.location) {
  const params = new URLSearchParams(locationLike?.search || "");
  return /\/student\/(?:index\.html)?$/.test(locationLike?.pathname || "") && params.getAll("view").length === 1 && params.get("view") === "public";
}
export function loginEntryPath(role, locationLike) {
  const params = new URLSearchParams(), coach = bookingContext(locationLike.search);
  if (coach) params.set("coach", coach);
  const next = safeNextPath(new URLSearchParams(locationLike.search).get("next"), { ...locationLike, origin: locationLike.origin, pathname: locationLike.pathname, href: locationLike.href, role, fallback: "" });
  if (next) params.set("next", next);
  return loginDestination(role, locationLike) + (params.size ? `?${params}` : "");
}
export function roleMismatchNotice(role, locationLike) {
  if (role === "admin") return { text: "这是管理员账号，请使用管理员专用入口。", href: null };
  if (!["student", "coach"].includes(role)) return { text: "账号入口不匹配，请重新连接核对。", href: null };
  return { text: `这是${roleLabel(role)}账号，请前往${roleLabel(role)}入口。`, href: loginEntryPath(role, locationLike) };
}
