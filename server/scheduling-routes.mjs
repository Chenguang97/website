import { json } from "./http-response.mjs";
import { allowsOrigin, readRouteInput, parseRouteInput } from "./route-input.mjs";
import { estimateGoogleRoute } from "./google-routes.mjs";

// Shared route business boundary, not an HTTP server or authentication layer.
// True means the exact API was handled, including its legacy error response.
export function createSchedulingRouteHandler({ mapsApiKey = "", fetchImpl = fetch } = {}) {
  return async function handleSchedulingRoute(req, res, pathname) {
    const status = pathname === "/api/scheduling/status" && req.method === "GET";
    const route = pathname === "/api/scheduling/route" && req.method === "POST";
    if (!status && !route) return false;
    try {
      if (status) {
        json(res, 200, { configured: Boolean(mapsApiKey) });
        return true;
      }
      // Preserve the dev API's browser restriction. Product additionally gates
      // Host, exact Origin, session and CSRF before reaching this handler.
      if (!allowsOrigin(req.headers)) {
        json(res, 403, { error: "请求来源不允许。" });
        return true;
      }
      if (!mapsApiKey) {
        json(res, 503, { error: "路线服务尚未配置。请先填写并保存总通勤时间。", code: "not-configured" });
        return true;
      }
      const body = await readRouteInput(req);
      if (body.status) {
        json(res, body.status, body.data);
        return true;
      }
      const input = parseRouteInput(body.input);
      if (!input) {
        json(res, 400, { error: "请填写准确的冰场地址及未来出发时间。" });
        return true;
      }
      const result = await estimateGoogleRoute(input, { mapsApiKey, fetchImpl });
      json(res, result.status, result.data);
    } catch {
      // Do not let product's outer typed error mapping change the old route wire.
      if (!res.headersSent) json(res, 500, { error: "请求未完成，请稍后重试。" });
      else res.end();
    }
    return true;
  };
}
