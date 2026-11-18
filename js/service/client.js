import { immutableCopy } from "./immutable.js";
const failure = (code, message, extra = {}) => Object.freeze({ ok: false, status: 0, code, message, retryable: false, ...extra });
const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const validUser = user => user === null || object(user) && typeof user.id === "string" && ["student", "coach", "admin"].includes(user.role) && ["active", "pending", "suspended"].includes(user.status);

export function createProductClient({ fetchImpl = (...args) => globalThis.fetch(...args), origin = globalThis.location?.origin || "http://localhost", createId = () => globalThis.crypto.randomUUID(), onChange = () => {}, timeoutMs = 15000, publicView = false, staticFile = globalThis.location?.protocol === "file:" } = {}) {
  let context = Object.freeze({ mode: "uninitialized", service: false, user: null }), session = null, bootstrap = null;
  let knownService = false, destroyed = false, generation = 0, projectionRequest = 0, acceptedRequest = 0, projectionSequence = 0, reloadRequired = false, identityRefreshed = false;
  const publicProfiles = new Map(), pending = new Set();
  const setContext = mode => { context = Object.freeze({ mode, service: knownService, reloadRequired, ...(publicView ? { publicView: true } : {}), user: session?.user || null }); onChange(); };
  function invalidate() { generation++; bootstrap = null; publicProfiles.clear(); for (const controller of pending) controller.abort(); onChange(); }
  function acceptSession(data) {
    if (publicView && data?.user !== null) return false;
    if (!object(data) || data.service !== true || !validUser(data.user) || !(data.csrfToken === null || typeof data.csrfToken === "string")) return false;
    if (session?.user?.id !== data.user?.id || session?.user?.role !== data.user?.role || session?.user?.status !== data.user?.status || session?.user?.coachId !== data.user?.coachId) invalidate();
    knownService = true;
    session = immutableCopy(data); setContext("service"); return true;
  }
  async function request(path, { body, method = body === undefined ? "GET" : "POST", headers = {}, signal } = {}) {
    if (destroyed) return failure("disposed", "连接已关闭。");
    if (publicView && method !== "GET") return failure("public-readonly", "公开预览不能执行账号或保存操作。");
    const requestEpoch = generation;
    const controller = new AbortController(); pending.add(controller);
    let timeout = false;
    const timer = setTimeout(() => { timeout = true; controller.abort(); }, timeoutMs);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    try {
      const url = new URL(path, origin);
      if (url.origin !== new URL(origin).origin) return failure("origin", "不允许跨站请求。");
      const response = await fetchImpl(url.href, { method, credentials: publicView ? "omit" : "same-origin", cache: "no-store", signal: controller.signal,
        headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(method !== "GET" && session?.csrfToken ? { "X-CSRF-Token": session.csrfToken } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (requestEpoch !== generation) return failure("superseded", "会话已变化，请重新载入。", { retryable: true });
      if (controller.signal.aborted) return failure(timeout ? "timeout" : "aborted", timeout ? "连接超时，请重试。" : "请求已取消。", { retryable: timeout });
      const type = response.headers.get("content-type") || "";
      if (response.headers.get("x-product-service")) knownService = true;
      const text = await response.text();
      if (requestEpoch !== generation) return failure("superseded", "会话已变化，请重新载入。", { retryable: true });
      if (controller.signal.aborted) return failure(timeout ? "timeout" : "aborted", "请求未完成，请重试。", { retryable: timeout });
      let data;
      const initialProbe = !knownService && path === "/api/auth/session" && response.status === 404;
      try { data = JSON.parse(text); } catch {
        const staticPage = /html/i.test(type) && /<(?:!doctype|html)/i.test(text) && /404|not found/i.test(text);
        const staticText = /text\/plain/i.test(type) && /^(?:404\b|not found\b|文件不存在)/i.test(text.trim());
        if (initialProbe && (staticPage || staticText)) return Object.freeze({ ok: true, status: 404, staticAbsence: true, data: null });
        return failure("protocol", "服务返回了无法识别的数据。", { status: response.status });
      }
      if (data?.service === true) knownService = true;
      if (publicView && data?.user != null) return failure("public-identity", "公开预览收到非匿名数据，已停止载入。", { status: response.status });
      // Exact existing Node static API-absence envelope, never arbitrary JSON errors.
      if (initialProbe && !knownService && object(data) && Object.keys(data).length === 1 && data.error === "接口不存在。") {
        return Object.freeze({ ok: true, status: 404, staticAbsence: true, data: null });
      }
      if (!response.ok) {
        if (response.status === 401) { invalidate(); session = null; setContext(knownService ? "service" : "error"); }
        return failure(typeof data?.code === "string" ? data.code : `http-${response.status}`, typeof data?.message === "string" ? data.message : "请求失败，请重试。", {
          status: response.status, retryable: response.status >= 500 || response.status === 429,
          ...(object(data?.details) ? { details: immutableCopy(data.details) } : {}),
        });
      }
      if (!object(data) || data.ok === false) return failure("protocol", "服务没有确认操作结果。", { status: response.status });
      return Object.freeze({ ok: true, status: response.status, data: immutableCopy(data) });
    } catch (error) {
      if (requestEpoch !== generation) return failure("superseded", "会话已变化，请重新载入。", { retryable: true });
      return failure(controller.signal.aborted ? timeout ? "timeout" : "aborted" : "network", controller.signal.aborted && !timeout ? "请求已取消。" : "无法连接服务，请检查连接后重试。", { retryable: timeout || !controller.signal.aborted });
    } finally {
      clearTimeout(timer); pending.delete(controller); signal?.removeEventListener("abort", abort);
    }
  }
  async function getSession() {
    if (destroyed) return failure("disposed", "连接已关闭。");
    if (staticFile && !knownService) { setContext("demo"); return Object.freeze({ ok: true, status: 0, mode: "demo", data: Object.freeze({ service: false, user: null }) }); }
    const epoch = generation;
    const receipt = await request("/api/auth/session");
    if (generation !== epoch) return failure("superseded", "会话已变化，请重试。", { retryable: true });
    if (receipt.staticAbsence) { session = null; setContext("demo"); return Object.freeze({ ok: true, status: 404, mode: "demo", data: Object.freeze({ service: false, user: null }) }); }
    if (!receipt.ok) { if (!knownService) setContext("error"); return receipt; }
    if (!acceptSession(receipt.data)) { setContext("error"); return failure("protocol", "会话响应不完整。", { status: receipt.status }); }
    if (reloadRequired) identityRefreshed = true;
    return receipt;
  }
  function changedIdentityReceipt(status = 0) {
    return failure(!identityRefreshed ? "session-check-required" : session?.user ? "identity-changed" : "session-expired",
      !identityRefreshed ? "登录状态已变化，暂时无法验证，请重新载入。" : session?.user ? "账号状态已更新，请重新载入页面。" : "登录已失效，请重新登录。",
      { status, reload: true, requiresAuth: identityRefreshed && !session?.user, sessionRefreshed: identityRefreshed, retryable: !identityRefreshed });
  }
  async function refreshChangedIdentity(status) {
    // Quarantine old actor data before the verification request can yield.
    reloadRequired = true; identityRefreshed = false; invalidate(); session = null; setContext("service");
    const refreshed = await getSession();
    identityRefreshed = refreshed.ok;
    return changedIdentityReceipt(status);
  }
  async function auth(path, body) {
    if (publicView) return failure("public-readonly", "公开预览不能执行账号操作。");
    if (["/api/auth/login", "/api/auth/register"].includes(path) && reloadRequired) return changedIdentityReceipt();
    if (["/api/auth/login", "/api/auth/register"].includes(path) && session?.user) return failure("switch-required", "请先切换账号，再登录或注册。");
    if (context.mode !== "service") return failure("service-unavailable", "当前是本地预览，真实账号服务尚未连接。");
    const epoch = generation;
    const receipt = await request(path, { body });
    if (!receipt.ok) return receipt;
    if (epoch !== generation) return failure("superseded", "会话已变化，请重新检查登录状态。", { retryable: true });
    if (path === "/api/auth/logout" ? receipt.data.user !== null : !receipt.data.user) return failure("protocol", "服务未确认账号状态。", { status: receipt.status });
    const expectedRole = path === "/api/auth/login" ? body.entryRole : path === "/api/auth/register" ? body.role : null;
    if (expectedRole && receipt.data.user?.role !== expectedRole) {
      // A legacy/misconfigured server may already have issued a cookie. Do not
      // install its private projection or claim a safe successful entrance.
      reloadRequired = true; invalidate(); session = null; setContext("service");
      const verified = await getSession();
      return failure("role-mismatch", "服务已建立其他角色会话，请核对当前账号并切换。", { status: receipt.status, sessionChanged: true, reload: true,
        ...(verified.ok && session?.user ? { details: { role: session.user.role } } : {}) });
    }
    if (!acceptSession(receipt.data)) return failure("protocol", "服务未确认账号状态。", { status: receipt.status });
    invalidate(); return receipt;
  }
  function acceptProjection(packet, epoch, order, command = false) {
    if (epoch !== generation || destroyed) return failure("superseded", "会话已变化，请重新载入。", { retryable: true });
    if (!Number.isInteger(packet.revision) || packet.revision < 0 || !object(packet.data) || !object(packet.data.coachProfiles) || !Object.values(packet.data.coachProfiles).every(object) || !Array.isArray(packet.data.slots) || !object(packet.data.scheduling) || !Array.isArray(packet.data.blockedExceptions) || !Array.isArray(packet.data.bookingRequests) || !Array.isArray(packet.data.rinks) || !Array.isArray(packet.data.freestyleSessions)) return failure("protocol", "服务数据版本不完整。");
    if (bootstrap && packet.revision < bootstrap.revision) return failure("stale-response", "已收到较新的服务数据，请重新载入。", { retryable: true });
    if (bootstrap && packet.revision === bootstrap.revision && order < acceptedRequest) return failure("stale-response", "已有较新的同版本服务投影。", { retryable: true });
    // A receipt replay can contain an older time-derived view at the SAME DB
    // revision. An existing confirmed cache is preferable to that stored receipt.
    if (command && bootstrap && packet.revision === bootstrap.revision) return failure("stale-response", "操作已确认，保留当前投影。", { retryable: true });
    acceptedRequest = order;
    projectionSequence++;
    bootstrap = immutableCopy({ service: true, user: session?.user || null, revision: packet.revision, sequence: projectionSequence, data: { ...packet.data, coachProfiles: Object.fromEntries(Object.entries(packet.data.coachProfiles).map(([id, profile]) => [id, { ...profile, coachId: id }])) },
      capabilities: packet.capabilities || bootstrap?.capabilities || {} }); onChange(); return null;
  }
  async function readOnlyRequest(path, options) {
    if (reloadRequired) return changedIdentityReceipt();
    if (context.mode !== "service") return failure("service-unavailable", "尚未连接账号服务。");
    const epoch = generation, receipt = await request(path, options);
    return epoch === generation ? receipt : failure("superseded", "会话已变化，请重新载入。", { retryable: true });
  }
  const client = {
    readContext: () => context, readSession: () => session, readBootstrap: () => bootstrap,
    readPublicCoachProfile: id => publicProfiles.get(id) || null,
    readPublicCoachProfiles: () => Object.freeze([...publicProfiles.values()]),
    getSession,
    login: ({ email, password, remember = false, entryRole }) => entryRole !== undefined && !["student", "coach", "admin"].includes(entryRole) ? Promise.resolve(failure("role", "请选择正确的登录入口。")) : auth("/api/auth/login", { email, password, remember: Boolean(remember), ...(entryRole === undefined ? {} : { entryRole }) }),
    register: ({ name, email, password, role }) => ["student", "coach"].includes(role) ? auth("/api/auth/register", { name, email, password, role }) : Promise.resolve(failure("role", "请选择学生或教练申请。")),
    async logout() { return auth("/api/auth/logout", {}); },
    changePassword: ({ currentPassword, newPassword }) => auth("/api/auth/change-password", { currentPassword, newPassword }),
    async getBootstrap() {
      if (reloadRequired) return changedIdentityReceipt();
      if (context.mode !== "service") return failure("service-unavailable", "尚未连接账号服务。");
      const epoch = generation, order = ++projectionRequest, receipt = await request("/api/bootstrap");
      if (!receipt.ok) return receipt;
      if (epoch !== generation) return failure("superseded", "会话已变化，请重新载入。", { retryable: true });
      if (receipt.data.service !== true || !validUser(receipt.data.user)) return failure("protocol", "服务数据所属账号不完整。", { status: receipt.status });
      if (receipt.data.user?.id !== session?.user?.id || receipt.data.user?.role !== session?.user?.role || receipt.data.user?.coachId !== session?.user?.coachId || receipt.data.user?.status !== session?.user?.status) return refreshChangedIdentity(receipt.status);
      const error = acceptProjection(receipt.data, epoch, order); return error ? Object.freeze({ ...error, status: receipt.status }) : receipt;
    },
    async getPublicCoachProfile(id) {
      if (reloadRequired) return changedIdentityReceipt();
      if (context.mode !== "service") return failure("service-unavailable", "尚未连接账号服务。");
      const epoch = generation, receipt = await request(`/api/coaches/${encodeURIComponent(id)}/public`);
      if (!receipt.ok) return receipt;
      if (epoch !== generation) return failure("superseded", "会话已变化，请重试。", { retryable: true });
      if (receipt.data.service !== true || !object(receipt.data.profile) || (receipt.data.profile.id || receipt.data.profile.coachId) !== id) return failure("protocol", "公开资料响应不完整。");
      publicProfiles.set(id, immutableCopy({ ...receipt.data, profile: { ...receipt.data.profile, coachId: id } })); onChange(); return receipt;
    },
    createCommand(type, payload, { expectedRevision = bootstrap?.revision, id = createId() } = {}) {
      if (publicView) throw new TypeError("公开预览不能建立保存命令。");
      if (typeof type !== "string" || !type || typeof id !== "string" || !id || !object(payload) || !Number.isInteger(expectedRevision) || expectedRevision < 0) throw new TypeError("命令需要类型、标识、数据与已确认版本。");
      return immutableCopy({ id, expectedRevision, type, payload });
    },
    async executeCommand(command) {
      if (publicView) return failure("public-readonly", "公开预览不能提交操作。");
      if (reloadRequired) return changedIdentityReceipt();
      if (context.mode !== "service") return failure("service-unavailable", "当前模式不能提交服务操作。");
      let fixed;
      try { fixed = client.createCommand(command.type, command.payload, command); } catch { return failure("command", "命令数据或版本不完整。"); }
      const epoch = generation, order = ++projectionRequest, receipt = await request("/api/commands", { body: fixed, headers: { "Idempotency-Key": fixed.id } });
      if (!receipt.ok) return Object.freeze({ ...receipt, command: fixed });
      if (receipt.data.ok !== true) return failure("protocol", "服务没有确认操作完成。", { command: fixed });
      const error = acceptProjection(receipt.data, epoch, order, true);
      // An old idempotent receipt is a real success, but must never replace a newer cache.
      if (error?.code === "stale-response") return Object.freeze({ ...receipt, command: fixed, stale: true });
      return error ? Object.freeze({ ...error, status: receipt.status, command: fixed }) : Object.freeze({ ...receipt, command: fixed, stale: false });
    },
    getPreview: payload => readOnlyRequest("/api/schedule/preview", { body: payload }),
    getAvailability(query = {}) {
      const allowed = new Set(["coachId", "date", "lessonId", "location", "start", "end", "duration"]);
      if (!object(query) || Object.keys(query).some(key => !allowed.has(key))) return Promise.resolve(failure("query", "时间查询字段不完整。"));
      const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)]));
      return readOnlyRequest(`/api/availability?${params}`);
    },
    destroy() { if (destroyed) return; destroyed = true; invalidate(); session = null; setContext("error"); for (const controller of pending) controller.abort(); pending.clear(); },
  };
  return Object.freeze(client);
}
