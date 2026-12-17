import http from "node:http";
import { createSchedulingRouteHandler } from "../scheduling-routes.mjs";
import { sendJson } from "./json-response.mjs";
import { openProductStore } from "./store.mjs";
import { defaultDatabasePath } from "./database-path.mjs";
import { serveProductStatic } from "./static.mjs";
import { createAuthService } from "./auth.mjs";
import { ProductError, requireCondition } from "./errors.mjs";

export function readJsonBody(req, { maxBytes = 2 * 1024 * 1024 } = {}) {
  if (Object.hasOwn(req, "productBody")) return Promise.resolve(req.productBody);
  if (req.productBodyPromise) return req.productBodyPromise;
  requireCondition(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"] || ""), 415, "content-type", "请使用 JSON 请求。");
  req.productBodyPromise = new Promise((resolve, reject) => {
    let size = 0;
    let failed = false;
    const chunks = [];
    req.on("data", chunk => {
      size += Buffer.byteLength(chunk);
      if (size > maxBytes) {
        if (!failed) reject(new ProductError(413, "body-too-large", "请求内容过大。"));
        failed = true;
        chunks.length = 0;
      } else if (!failed) chunks.push(Buffer.from(chunk));
    });
    req.on("end", () => {
      if (failed) return;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        requireCondition(value && typeof value === "object" && !Array.isArray(value), 400, "invalid-json", "请求必须是 JSON 对象。");
        req.productBody = value;
        resolve(value);
      } catch (error) {
        reject(error instanceof ProductError ? error : new ProductError(400, "invalid-json", "请求格式无效。"));
      }
    });
    req.on("error", () => reject(new ProductError(400, "invalid-body", "请求未完整接收。")));
    req.on("aborted", () => reject(new ProductError(400, "invalid-body", "请求未完整接收。")));
  });
  return req.productBodyPromise;
}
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
export function createProductServer({ databasePath = defaultDatabasePath(), clock = () => new Date(), businessHandler = null, publicOrigin, mapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "", fetchImpl = fetch, authOptions = {} } = {}) {
  // Validate fixed origin before creating any DB files.
  if (publicOrigin) {
    const parsed = new URL(publicOrigin);
    requireCondition(["http:", "https:"].includes(parsed.protocol) && parsed.origin === publicOrigin, 500, "configuration", "服务公开地址必须是完整 origin。");
  }
  const store = openProductStore({ databasePath });
  const auth = createAuthService({ ...authOptions, store, clock });
  const handleSchedulingRoute = createSchedulingRouteHandler({ mapsApiKey, fetchImpl });
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Product-Service", "1");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    // No page of this product is meant to be framed (clickjacking defence).
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    try {
      const origin = requestOrigin(req, publicOrigin, server);
      const url = new URL(req.url, origin);
      requireCondition(url.origin === origin, 400, "invalid-url", "请求地址无效。");
      let context = auth.resolve(req);
      const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      const isApi = url.pathname.startsWith("/api/");
      if (isApi && unsafe) sameOrigin(req, origin);
      if (url.pathname === "/api/product/status" && req.method === "GET") {
        return sendJson(res, 200, { service: true, version: 1, capabilities: { authentication: true, durableStorage: true, business: Boolean(businessHandler), passwordChange: true, passwordRecovery: false, emailDelivery: false, maps: Boolean(mapsApiKey) } });
      }
      if (url.pathname.startsWith("/api/auth/")) {
        if (url.pathname === "/api/auth/session" && req.method === "GET") return sendJson(res, 200, auth.sessionResponse(context));
        requireCondition(req.method === "POST", 405, "method", "此接口需要 POST 请求。");
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        if (context.session) auth.checkCsrf(req, context.session);
        const secure = origin.startsWith("https:");
        let result;
        switch (url.pathname) {
          case "/api/auth/login": result = await auth.login(req, res, body, context, secure); break;
          case "/api/auth/register": result = await auth.register(req, res, body, context, secure); break;
          case "/api/auth/logout": result = auth.logout(req, res, context, secure); break;
          case "/api/auth/change-password": result = await auth.changePassword(req, res, body, context, secure); break;
          case "/api/auth/recover":
          case "/api/auth/forgot-password": throw new ProductError(501, "recovery-unavailable", "密码找回服务尚未连接，请联系本地管理员。");
          default: throw new ProductError(404, "not-found", "接口不存在。");
        }
        return sendJson(res, 200, result);
      }
      if (url.pathname === "/api/scheduling/status" && req.method === "GET") return await handleSchedulingRoute(req, res, url.pathname);
      if (isApi) {
        if (unsafe) {
          requireCondition(context.user, 401, "authentication-required", "请先登录。");
          auth.checkCsrf(req, context.session);
          if (url.pathname === "/api/scheduling/route" && req.method === "POST") {
            requireCondition(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"] || ""), 415, "content-type", "请使用 JSON 请求。");
            return await handleSchedulingRoute(req, res, url.pathname);
          }
          await readJsonBody(req);
          context = auth.resolve(req);
          requireCondition(context.user, 401, "authentication-required", "请先重新登录。");
          auth.checkCsrf(req, context.session);
        }
        if (businessHandler && await businessHandler({ req, res, url, user: context.user, session: context.session, store, now: clock() })) return;
        return sendJson(res, 501, { ok: false, code: "business-unavailable", message: "业务接口尚未接入此服务实例。" });
      }
      await serveProductStatic(req, res, url, { user: context.user });
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      const known = error instanceof ProductError;
      const status = known ? error.status : 500;
      if (known && status === 429) res.setHeader("Retry-After", String(error.details?.retryAfter || 60));
      sendJson(res, status, { ok: false, code: known ? error.code : "internal", message: known ? error.message : "请求未完成，请稍后重试。", ...(known && error.details !== undefined ? { details: error.details } : {}) });
    }
  });
  Object.defineProperties(server, { productStore: { value: store }, closeProductStore: { value: () => store.close() } });
  server.once("close", () => store.close());
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  return server;
}
