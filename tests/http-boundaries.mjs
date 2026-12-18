import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createDevServer } from "./fixtures/native-http.mjs";

// Dispatch the actual request listener without binding a socket or starting a service.
function request(server, url, { method = "GET", raw, body, origin } = {}) {
  return new Promise((resolve) => {
    const input = raw ?? (body === undefined ? "" : JSON.stringify(body));
    const req = Readable.from([input]);
    Object.assign(req, { method, url, headers: { host: "localhost:43171", ...(origin ? { origin } : {}) } });
    const result = { headers: {} };
    server.emit("request", req, {
      headersSent: false,
      writeHead(status, headers = {}) { this.headersSent = true; result.status = status; Object.assign(result.headers, headers); return this; },
      end(data = "") { result.body = data.toString(); resolve(result); },
    });
  });
}
const input = { from: "place_id:abc123", to: " B Arena, Phoenix ", departureTime: "2035-01-01T12:00:00Z" };
let sent;
const server = createDevServer({ mapsApiKey: "secret-only-server", fetchImpl: async (url, options) => {
  sent = { url, options };
  return { ok: true, json: async () => ({ routes: [{ duration: "60.1s" }] }) };
} });
const call = (options) => request(server, "/api/scheduling/route", { method: "POST", ...options });
const success = await call({ body: input, origin: "http://localhost:43171" });
assert.equal(success.status, 200);
assert.deepEqual(Object.keys(JSON.parse(success.body)), ["drivingMinutes", "departureTime", "estimatedAt", "source"]);
assert.equal(JSON.parse(success.body).drivingMinutes, 2);
assert.equal(JSON.parse(success.body).departureTime, "2035-01-01T12:00:00.000Z");
assert(Number.isFinite(Date.parse(JSON.parse(success.body).estimatedAt)));
assert.equal(success.headers["Cache-Control"], "no-store");
assert.equal(sent.options.headers["X-Goog-FieldMask"], "routes.duration");
assert(sent.options.signal instanceof AbortSignal, "Provider call retains a bounded AbortSignal");
assert.deepEqual(JSON.parse(sent.options.body).origin, { placeId: "abc123" });
assert.deepEqual(JSON.parse(sent.options.body).destination, { address: "B Arena, Phoenix" });
assert(!success.body.includes("secret-only-server"));
assert.equal((await call({ raw: "{" })).status, 400);
assert.equal((await call({ raw: "x".repeat(4097) })).status, 413);
for (const body of [{}, [], { ...input, from: "x" }, { ...input, to: "x".repeat(301) }, { ...input, departureTime: "2000-01-01" }]) {
  assert.equal((await call({ body })).status, 400);
}
assert.equal((await call({ body: null })).status, 400, "Null route input is rejected as invalid input");
assert.equal((await call({ body: input, origin: "invalid-url" })).status, 403);
assert.equal((await call({ body: input, origin: "null" })).status, 403, "Opaque Origin is a foreign origin, not a server failure");
assert.equal((await call({ body: input, origin: "https://elsewhere.test" })).status, 403);
const disabled = createDevServer({ mapsApiKey: "" });
assert.equal((await request(disabled, "/api/scheduling/route", { method: "POST", raw: "{" })).status, 503, "Configuration check keeps precedence over input parsing");
assert.equal((await request(disabled, "/api/scheduling/status")).body, '{"configured":false}');
assert.equal((await request(server, "/api/scheduling/status")).body, '{"configured":true}');
assert.equal((await request(server, "/api/scheduling/status", { method: "POST" })).status, 404);
assert.equal((await request(server, "/api/scheduling/route")).status, 404);
for (const [response, expected] of [
  [{ ok: false }, 502],
  [{ ok: true, json: async () => ({ routes: [] }) }, 422],
  [{ ok: true, json: async () => ({ routes: [{ duration: "0s" }] }) }, 422],
  [{ ok: true, json: async () => ({ routes: [{ duration: "bad" }] }) }, 422],
  [{ ok: true, json: async () => { throw Error("bad JSON"); } }, 500],
]) {
  const provider = createDevServer({ mapsApiKey: "secret", fetchImpl: async () => response });
  assert.equal((await request(provider, "/api/scheduling/route", { method: "POST", body: input })).status, expected);
}
for (const name of ["TimeoutError", "AbortError", "TypeError"]) {
  const provider = createDevServer({ mapsApiKey: "secret", fetchImpl: async () => { throw Object.assign(new Error("private failure"), { name }); } });
  const failed = await request(provider, "/api/scheduling/route", { method: "POST", body: input });
  assert.equal(failed.status, 500); assert(!failed.body.includes("private failure"));
}
const coach = await request(server, "/coach/");
assert.equal(coach.status, 200); assert(coach.body.includes("coach-entry.js"));
assert.equal(coach.headers["Content-Type"], "text/html; charset=utf-8");
assert.equal(coach.headers["X-Content-Type-Options"], "nosniff");
assert.equal(coach.headers["Cache-Control"], "no-cache");
const head = await request(server, "/coach/", { method: "HEAD" });
assert.equal(head.status, 200); assert.equal(head.body, "");
assert.equal((await request(server, "/coach/", { method: "POST" })).status, 405);
for (const file of ["/.git/config", "/server/dev-server.mjs", "/Server/dev-server.mjs", "/SERVER/product/http.mjs", "/node_modules/esbuild/package.json", "/Node_Modules/esbuild/package.json", "/%2Ehidden"]) {
  assert.equal((await request(server, file)).status, 404);
}
assert.equal((await request(server, "/missing-file.html")).status, 404, "A missing file is not found, not a server failure");
assert.equal((await request(server, "/%ZZ")).status, 400, "Malformed percent-encoding is a bad request");
console.log("HTTP provider/error/static contract tests passed without starting a server.");
