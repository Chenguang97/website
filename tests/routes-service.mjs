import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createDevServer } from "./fixtures/native-http.mjs";

function request(server, route, { method = "GET", body, origin } = {}) {
  return new Promise((resolve) => {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    Object.assign(req, { method, url: route, headers: { host: "127.0.0.1:4173", ...(origin ? { origin } : {}) } });
    const result = { headers: {} };
    server.emit("request", req, { setHeader(key, value) { result.headers[key] = value; }, writeHead(status, headers = {}) { result.status = status; Object.assign(result.headers, headers); return this; }, end(body = "") { result.body = body.toString(); resolve(result); } });
  });
}
const absent = createDevServer({ mapsApiKey: "" });
assert.deepEqual(JSON.parse((await request(absent, "/api/scheduling/status")).body), { configured: false });
assert.equal((await request(absent, "/api/scheduling/route", { method: "POST", body: {} })).status, 503);
let sent;
const configured = createDevServer({ mapsApiKey: "test-server-key", fetchImpl: async (url, options) => { sent = { url, options }; return { ok: true, json: async () => ({ routes: [{ duration: "1660s" }] }) }; } });
const input = { from: "A Ice Arena, Phoenix", to: "B Ice Arena, Phoenix", departureTime: "2035-01-01T12:00:00Z" };
const result = await request(configured, "/api/scheduling/route", { method: "POST", body: input });
assert.equal(result.status, 200);
assert.equal(JSON.parse(result.body).drivingMinutes, 28);
assert(!result.body.includes("test-server-key"));
assert.equal(sent.url, "https://routes.googleapis.com/directions/v2:computeRoutes");
assert.equal(sent.options.headers["X-Goog-Api-Key"], "test-server-key");
assert.equal(JSON.parse(sent.options.body).routingPreference, "TRAFFIC_AWARE");
assert.equal(JSON.parse(sent.options.body).departureTime, input.departureTime.replace("Z", ".000Z"));
assert.equal((await request(configured, "/api/scheduling/route", { method: "POST", body: input, origin: "https://untrusted.example" })).status, 403);
assert.equal((await request(configured, "/api/scheduling/route", { method: "POST", body: { ...input, departureTime: "bad" } })).status, 400);
assert.equal((await request(configured, "/.env")).status, 404);
const upstreamFailure = createDevServer({ mapsApiKey: "test-key", fetchImpl: async () => ({ ok: false }) });
assert.equal((await request(upstreamFailure, "/api/scheduling/route", { method: "POST", body: input })).status, 502);
const emptyRoute = createDevServer({ mapsApiKey: "test-key", fetchImpl: async () => ({ ok: true, json: async () => ({ routes: [] }) }) });
assert.equal((await request(emptyRoute, "/api/scheduling/route", { method: "POST", body: input })).status, 422);
console.log("Routes service tests passed (disabled, direction/date request, server-only key, invalid input and origin).");
