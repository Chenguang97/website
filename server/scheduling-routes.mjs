import { allowsOrigin, parseRouteInput } from "./route-input.mjs";
import { estimateGoogleRoute } from "./google-routes.mjs";
import { json } from "./hono-http.mjs";
function registerSchedulingRoutes(app, { mapsApiKey = "", fetchImpl = fetch, beforeRoute = async () => {
} } = {}) {
  app.all("/api/scheduling/status", (c, next) => c.req.method === "GET" ? json(c, { configured: Boolean(mapsApiKey) }) : next());
  app.all("/api/scheduling/route", async (c, next) => {
    if (c.req.method !== "POST") return next();
    await beforeRoute(c);
    try {
      if (!allowsOrigin(Object.fromEntries(c.req.raw.headers))) return json(c, { error: "请求来源不允许。" }, 403);
      if (!mapsApiKey) return json(c, { error: "路线服务尚未配置。请先填写并保存总通勤时间。", code: "not-configured" }, 503);
      let raw = "";
      if (c.req.raw.body) for await (const chunk of c.req.raw.body) {
        raw += Buffer.from(chunk);
        if (raw.length > 4096) return json(c, { error: "请求内容过大。" }, 413);
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return json(c, { error: "请求格式无效。" }, 400);
      }
      const input = parseRouteInput(body);
      if (!input) return json(c, { error: "请填写准确的冰场地址及未来出发时间。" }, 400);
      const result = await estimateGoogleRoute(input, { mapsApiKey, fetchImpl });
      return json(c, result.data, result.status);
    } catch {
      return json(c, { error: "请求未完成，请稍后重试。" }, 500);
    }
  });
}
export {
  registerSchedulingRoutes
};
