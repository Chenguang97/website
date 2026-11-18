import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProductServer } from "./product/http.mjs";
import { createProductApi } from "./product/product-api.mjs";
export { createProductServer } from "./product/http.mjs";

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createProductServer({ publicOrigin: process.env.WEBSITE_PUBLIC_ORIGIN, businessHandler: createProductApi() });
  const port = Number(process.env.PORT || 4174);
  server.listen(port, "127.0.0.1", () => {
    console.log(`Local product: http://127.0.0.1:${server.address().port}/coach/`);
    console.log("Real local authentication, role APIs and SQLite are connected. No automatic seed/import.");
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => server.close());
}
