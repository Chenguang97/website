import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { json } from "./http-response.mjs";
import { serveStatic } from "./static-files.mjs";
import { createSchedulingRouteHandler } from "./scheduling-routes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export function createDevServer({ mapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "", fetchImpl = fetch } = {}) {
  const handleSchedulingRoute = createSchedulingRouteHandler({ mapsApiKey, fetchImpl });
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (await handleSchedulingRoute(req, res, url.pathname)) return;
      if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "接口不存在。" });
      await serveStatic(req, res, url.pathname, root);
    } catch { if (!res.headersSent) json(res, 500, { error: "请求未完成，请稍后重试。" }); else res.end(); }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  createDevServer().listen(port, "127.0.0.1", () => console.log(`Coach workspace: http://127.0.0.1:${port}/coach/`));
}
