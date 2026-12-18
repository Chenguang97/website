import { createHttpApp, nativeServer, json, readBody, authRequest } from "../hono-http.mjs";
import { registerProductRoutes } from "../product-routes.mjs";
import { registerSchedulingRoutes } from "../scheduling-routes.mjs";
import { openProductStore } from "./store.mjs";
import { defaultDatabasePath } from "./database-path.mjs";
import { readProductStatic } from "./static.mjs";
import { createAuthService } from "./auth.mjs";
import { ProductError, requireCondition } from "./errors.mjs";
function requestOrigin(req, publicOrigin, server) {
  const host = req.headers.host;
  requireCondition(typeof host === "string", 400, "invalid-host", "请求地址无效。");
  if (publicOrigin) {
    requireCondition(host === new URL(publicOrigin).host, 421, "invalid-host", "请求地址不属于此服务。");
    return publicOrigin;
  }
  const port = server.address()?.port || req.socket?.localPort;
  const allowed = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
  requireCondition(Number.isInteger(port) && allowed.includes(host), 421, "invalid-host", "请求地址不属于此本地服务。");
  return `${req.socket?.encrypted ? "https" : "http"}://${host}`;
}
function sameOrigin(req, origin) {
  requireCondition(typeof req.headers.origin === "string" && req.headers.origin === origin && req.headers["sec-fetch-site"] !== "cross-site", 403, "origin", "请求来源不允许。");
}
function createProductServer({ databasePath = defaultDatabasePath(), clock = () => /* @__PURE__ */ new Date(), businessHandler = null, publicOrigin, mapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "", fetchImpl = fetch, authOptions = {}, registerBusiness } = {}) {
  if (publicOrigin) {
    const parsed = new URL(publicOrigin);
    requireCondition(["http:", "https:"].includes(parsed.protocol) && parsed.origin === publicOrigin, 500, "configuration", "服务公开地址必须是完整 origin。");
  }
  const store = openProductStore({ databasePath });
  const auth = createAuthService({ ...authOptions, store, clock, writeCookie: (c, value) => c.header("Set-Cookie", value) });
  const securityHeaders = {
    "X-Product-Service": "1", "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'"
  };
  const app = createHttpApp(), server = nativeServer(app, securityHeaders);
  app.use("*", async (c, next) => {
    for (const [name, value] of Object.entries(securityHeaders)) c.header(name, value);
    const req = authRequest(c), origin = requestOrigin(req, publicOrigin, server);
    const url = new URL(c.env?.incoming?.url || c.req.url, origin);
    requireCondition(url.origin === origin, 400, "invalid-url", "请求地址无效。");
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
    if (url.pathname.startsWith("/api/") && unsafe) sameOrigin(req, origin);
    c.set("origin", origin);
    c.set("url", url);
    c.set("context", auth.resolve(req));
    c.set("unsafe", unsafe);
    await next();
  });
  app.onError((error, c) => {
    const known = error instanceof ProductError, status = known ? error.status : 500;
    if (known && status === 429) c.header("Retry-After", String(error.details?.retryAfter || 60));
    return json(c, { ok: false, code: known ? error.code : "internal", message: known ? error.message : "请求未完成，请稍后重试。", ...known && error.details !== void 0 ? { details: error.details } : {} }, status);
  });
  app.all("/api/product/status", (c, next) => c.req.method === "GET" ? json(c, { service: true, version: 1, capabilities: { authentication: true, durableStorage: true, business: Boolean(businessHandler), passwordChange: true, passwordRecovery: false, emailDelivery: false, maps: Boolean(mapsApiKey) } }) : next());
  app.all("/api/auth/session", (c, next) => c.req.method === "GET" ? json(c, auth.sessionResponse(c.get("context"))) : next());
  const unavailable = () => {
    throw new ProductError(501, "recovery-unavailable", "密码找回服务尚未连接，请联系本地管理员。");
  };
  const actions = { "/api/auth/login": auth.login, "/api/auth/register": auth.register, "/api/auth/logout": (req, c, _body, context, secure) => auth.logout(req, c, context, secure), "/api/auth/change-password": auth.changePassword, "/api/auth/recover": unavailable, "/api/auth/forgot-password": unavailable };
  for (const [path, action] of Object.entries(actions)) app.use(path, async (c, next) => {
    c.set("authAction", action);
    await next();
  });
  app.all("/api/auth/*", async (c, next) => {
    if (!c.get("url").pathname.startsWith("/api/auth/")) return next();
    requireCondition(c.req.method === "POST", 405, "method", "此接口需要 POST 请求。");
    const body = await readBody(c, 16 * 1024), context = c.get("context"), req = authRequest(c);
    if (context.session) auth.checkCsrf(req, context.session);
    const action = c.get("authAction");
    if (!action) throw new ProductError(404, "not-found", "接口不存在。");
    return json(c, await action(req, c, body, context, c.get("origin").startsWith("https:")));
  });
  const gate = (c) => {
    const context = c.get("context");
    requireCondition(context.user, 401, "authentication-required", "请先登录。");
    auth.checkCsrf(authRequest(c), context.session);
  };
  registerSchedulingRoutes(app, { mapsApiKey, fetchImpl, beforeRoute: async (c) => {
    gate(c);
    requireCondition(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.req.header("content-type") || ""), 415, "content-type", "请使用 JSON 请求。");
  } });
  app.use("/api/*", async (c, next) => {
    if (c.get("url").pathname.startsWith("/api/") && c.get("unsafe")) {
      gate(c);
      c.set("body", await readBody(c));
      const context = auth.resolve(authRequest(c));
      requireCondition(context.user, 401, "authentication-required", "请先重新登录。");
      auth.checkCsrf(authRequest(c), context.session);
      c.set("context", context);
    }
    await next();
  });
  const businessInput = (c) => ({ req: { method: c.req.method, headers: Object.fromEntries(c.req.raw.headers), productBody: c.get("body") }, url: c.get("url"), user: c.get("context").user, session: c.get("context").session, store, now: clock() });
  if (businessHandler?.routes) registerProductRoutes(app, businessHandler, businessInput);
  if (registerBusiness) registerBusiness(app, businessInput);
  app.all("/api/*", (c, next) => c.get("url").pathname.startsWith("/api/") ? json(c, { ok: false, code: "business-unavailable", message: "业务接口尚未接入此服务实例。" }, 501) : next());
  app.all("*", async (c) => {
    const result = await readProductStatic({ method: c.req.method }, c.get("url"), { user: c.get("context").user });
    return c.body(result.body ?? null, result.status, result.headers);
  });
  Object.defineProperties(server, { productStore: { value: store }, closeProductStore: { value: () => store.close() } });
  server.once("close", () => store.close());
  server.requestTimeout = 3e4;
  server.headersTimeout = 15e3;
  return server;
}
export {
  createProductServer
};
