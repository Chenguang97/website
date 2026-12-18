import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHttpApp, nativeServer, json } from "./hono-http.mjs";
import { readStatic } from "./static-files.mjs";
import { registerSchedulingRoutes } from "./scheduling-routes.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function createDevServer({ mapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "", fetchImpl = fetch } = {}) {
  const app = createHttpApp();
  app.onError((_error, c) => json(c, { error: "请求未完成，请稍后重试。" }, 500));
  registerSchedulingRoutes(app, { mapsApiKey, fetchImpl });
  app.all("/api/*", (c, next) => new URL(c.req.url).pathname.startsWith("/api/") ? json(c, { error: "接口不存在。" }, 404) : next());
  app.all("*", async (c) => {
    const result = await readStatic({ method: c.req.method }, new URL(c.env?.incoming?.url || c.req.url, "http://localhost").pathname, root);
    return c.body(result.body ?? null, result.status, result.headers);
  });
  return nativeServer(app);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  createDevServer().listen(port, "127.0.0.1", () => console.log(`Coach workspace: http://127.0.0.1:${port}/coach/`));
}
export {
  createDevServer
};
