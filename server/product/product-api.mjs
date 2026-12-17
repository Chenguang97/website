import { sendJson } from "./json-response.mjs";
import { createDomainService } from "./domain-service.mjs";
import { fail, object } from "./business-values.mjs";
// A owns auth, JSON size/media type, Origin and CSRF gates. Its cached body is
// consumed here without reading an already-consumed IncomingMessage stream.
function createProductApi({ timeZone = process.env.WEBSITE_TIME_ZONE || "America/Phoenix", idFactory } = {}) {
  const services = /* @__PURE__ */ new WeakMap();
  return async function productApi({ req, res, url, user, store, now = /* @__PURE__ */ new Date() }) {
    const path = url.pathname;
    if (!["/api/bootstrap", "/api/availability", "/api/commands", "/api/schedule/preview"].includes(path) && !/^\/api\/coaches\/[^/]+\/public$/.test(path)) return false;
    try {
      if (!services.has(store)) services.set(store, createDomainService({ store, timeZone, idFactory }));
      const service = services.get(store);
      let result;
      if (path === "/api/availability" && req.method === "GET") result = service.availability(user, Object.fromEntries(url.searchParams), now);
      else if (path === "/api/bootstrap" && req.method === "GET") result = service.bootstrap(user, now);
      else if (/^\/api\/coaches\/[^/]+\/public$/.test(path) && req.method === "GET") {
        let coachId;
        try { coachId = decodeURIComponent(path.split("/")[3]); } catch { fail("invalid-url", "请求地址编码无效。", 400); }
        result = service.publicCoach(coachId);
      }
      else if (req.method === "POST" && path === "/api/schedule/preview") result = service.preview(user, object(req.productBody), now);
      else if (req.method === "POST" && path === "/api/commands") {
        const command = object(req.productBody);
        if (!command.id || req.headers["idempotency-key"] !== command.id) fail("idempotency-required", "Idempotency-Key 须与命令ID相同。", 400);
        result = service.execute(user, command, now);
      } else fail("method-not-allowed", "此资源不支持该方法。", 405);
      sendJson(res, 200, result);
    } catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
      let details = error.details;
      if (user?.role === "student" && details) {
        // Typed reasons survive; foreign booking IDs and private proposal facts
        // never escape through a failed command's diagnostic side channel.
        const own = Object.fromEntries(["revision", "leadMinutes", "cutoff"].filter(key => Object.hasOwn(details, key)).map(key => [key, details[key]]));
        if (details.issue) own.issue = Object.fromEntries(["code", "requiredMinutes"].filter(key => Object.hasOwn(details.issue, key)).map(key => [key, details.issue[key]]));
        details = own;
      }
      sendJson(res, status, { ok: false, code: status === 500 ? "internal-error" : error.code || "invalid", message: status === 500 ? "服务暂时无法处理，请重试。" : error.message, ...(status < 500 && details ? { details } : {}) });
    }
    return true;
  };
}
export {
  createProductApi
};
