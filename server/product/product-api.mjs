import { createDomainService } from "./domain-service.mjs";
import { fail, object } from "./business-values.mjs";

// Immutable route operations shared with native Hono registration.
// The domain does not import HTTP, serialize responses or select request paths.
const routes = Object.freeze([
  { method: "GET", path: "/api/availability", action: (input, service) => service.availability(input.user, Object.fromEntries(input.url.searchParams), input.now) },
  { method: "GET", path: "/api/bootstrap", action: (input, service) => service.bootstrap(input.user, input.now) },
  { method: "GET", path: "/api/coaches/:coachId/public", action(input, service) {
    let coachId;
    try { coachId = decodeURIComponent(input.url.pathname.split("/")[3]); }
    catch { fail("invalid-url", "请求地址编码无效。", 400); }
    return service.publicCoach(coachId);
  } },
  { method: "POST", path: "/api/schedule/preview", action: (input, service) => service.preview(input.user, object(input.req.productBody), input.now) },
  { method: "POST", path: "/api/commands", action(input, service) {
    const command = object(input.req.productBody);
    if (!command.id || input.req.headers["idempotency-key"] !== command.id) fail("idempotency-required", "Idempotency-Key 须与命令ID相同。", 400);
    return service.execute(input.user, command, input.now);
  } },
].map(Object.freeze));

export function createProductApi({ timeZone = process.env.WEBSITE_TIME_ZONE || "America/Phoenix", idFactory } = {}) {
  const services = new WeakMap();
  function errorResponse(error, user) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    let details = error.details;
    if (user?.role === "student" && details) {
      // Typed reasons survive; foreign booking IDs and private proposal facts
      // never escape through a failed command's diagnostic side channel.
      const own = Object.fromEntries(["revision", "leadMinutes", "cutoff"].filter(key => Object.hasOwn(details, key)).map(key => [key, details[key]]));
      if (details.issue) own.issue = Object.fromEntries(["code", "requiredMinutes"].filter(key => Object.hasOwn(details.issue, key)).map(key => [key, details.issue[key]]));
      details = own;
    }
    return { status, data: { ok: false, code: status === 500 ? "internal-error" : error.code || "invalid", message: status === 500 ? "服务暂时无法处理，请重试。" : error.message, ...(status < 500 && details ? { details } : {}) } };
  }
  function serviceFor(store) {
    if (!services.has(store)) services.set(store, createDomainService({ store, timeZone, idFactory }));
    return services.get(store);
  }
  return Object.freeze({ routes, serviceFor, errorResponse });
}
