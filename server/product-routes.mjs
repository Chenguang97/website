import { json } from "./hono-http.mjs";
import { fail } from "./product/business-values.mjs";
function registerProductRoutes(app, api, input) {
  for (const route of api.routes) {
    const handle = (c) => {
      const data = input(c);
      try {
        const service = api.serviceFor(data.store);
        if (c.req.method !== route.method) fail("method-not-allowed", "此资源不支持该方法。", 405);
        c.header("X-Content-Type-Options", "nosniff");
        return json(c, route.action(data, service));
      } catch (error) {
        const result = api.errorResponse(error, data.user);
        c.header("X-Content-Type-Options", "nosniff");
        return json(c, result.data, result.status);
      }
    };
    app.on(route.method, route.path, handle);
    app.all(route.path, handle);
  }
}
export {
  registerProductRoutes
};
