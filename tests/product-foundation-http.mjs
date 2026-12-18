import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { createProductServer, readJsonBody } from "./fixtures/native-http.mjs";
import { hashPassword } from "../server/product/auth.mjs";
import { ProductError } from "../server/product/errors.mjs";

// Test-double business handler output (Node-style response captured by the HTTP fixture).
function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(data));
}

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "product-foundation-http-"));
const staticLinks = fs.mkdtempSync(path.resolve("tests/product-foundation-links-"));
const databasePath = path.join(temporary, "real.sqlite");
let now = new Date("2035-01-01T12:00:00Z");
const clock = () => new Date(now);
const dispatch = process.argv.includes("--dispatch") || process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === "dispatch";
const portOf = instance => instance.address()?.port || 4174;
let server;
const activeServers = new Set();
async function start(options = {}) {
  const instance = createProductServer({ databasePath, clock, ...options });
  activeServers.add(instance);
  if (dispatch) return instance;
  try {
    await new Promise((resolve, reject) => { instance.once("error", reject); instance.listen(0, "127.0.0.1", resolve); });
    return instance;
  } catch (error) { instance.closeProductStore(); throw error; }
}
async function stop(instance) {
  if (dispatch) { instance.closeProductStore(); activeServers.delete(instance); return; }
  await new Promise((resolve, reject) => instance.close(error => error ? reject(error) : resolve()));
  activeServers.delete(instance);
}
function request(instance, route, { method = "GET", body, raw, headers = {}, cookie, csrf, origin } = {}) {
  return new Promise((resolve, reject) => {
    const port = portOf(instance);
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    if (dispatch) {
      const requestHeaders = { host: `127.0.0.1:${port}`,
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
        ...(cookie ? { cookie } : {}), ...(csrf ? { "x-csrf-token": csrf } : {}),
        ...(origin === false ? {} : { origin: origin || `http://127.0.0.1:${port}` }),
        ...Object.fromEntries(Object.entries(headers).map(([key,value]) => [key.toLowerCase(),value])),
      };
      const req = Readable.from(payload === undefined ? [] : [payload]);
      Object.assign(req, { url: route, method, headers: requestHeaders, socket: { localPort: port, remoteAddress: "127.0.0.1" } });
      const responseHeaders = {};
      const res = {
        headersSent: false,
        setHeader(key, value) { responseHeaders[key.toLowerCase()] = key.toLowerCase() === "set-cookie" ? [value] : value; },
        writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [key,value] of Object.entries(values)) this.setHeader(key,value); return this; },
        end(value = "") { const text = value.toString(); let json; try { json = JSON.parse(text); } catch {} resolve({ status: this.status, headers: responseHeaders, text, json }); },
      };
      instance.emit("request", req, res);
      return;
    }
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers: {
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      ...(origin === false ? {} : { Origin: origin || `http://127.0.0.1:${port}` }), ...headers,
    } }, res => {
      let text = ""; res.setEncoding("utf8"); res.on("data", chunk => text += chunk);
      res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on("error", reject); req.end(payload);
  });
}
const cookieOf = result => result.headers["set-cookie"]?.[0].split(";")[0];
const password = "FoundationTest2026!";
const register = (email, role = "student", extra = {}) => request(server, "/api/auth/register", { method: "POST", body: { name: "Test User", email, password, role, ...extra } });
const login = (email, extra = {}) => request(server, "/api/auth/login", { method: "POST", body: { email, password, ...extra } });
try {
  server = await start();
  assert.deepEqual((await request(server, "/api/auth/session", { origin: false })).json, { service: true, user: null, csrfToken: null });
  const status = await request(server, "/api/product/status");
  assert.equal(status.json.service, true); assert.equal(status.json.capabilities.business, false);
  assert.equal(status.json.capabilities.passwordRecovery, false);
  assert.equal((await request(server, "/api/bootstrap", { origin: false })).status, 501);
  assert.equal((await request(server, "/api/commands", { method: "POST", body: {} })).status, 401);
  for (const headers of [{ Host: "evil.example" }, { Host: `evil.example:${portOf(server)}` }, { Host: "127.0.0.1:1" }]) {
    assert.equal((await request(server, "/api/product/status", { headers, origin: false })).status, 421, "DNS rebinding / wrong port must not establish a trusted origin");
  }
  assert.equal((await request(server, "/api/auth/login", { method: "POST", body: {}, origin: "https://evil.example" })).status, 403);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", body: {}, origin: false })).status, 403);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", body: {}, headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", body: {}, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", raw: "{" })).status, 400);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", raw: "null" })).status, 400);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", raw: "x".repeat(17000) })).status, 413);
  assert.equal((await request(server, "/api/auth/session", { method: "POST", body: {} })).status, 404);
  assert.equal((await register("admin-attempt@example.test", "admin")).status, 400);
  assert.equal((await register("spoof@example.test", "coach", { coachId: "maya", status: "active" })).status, 400);
  assert.equal((await register("short@example.test", "student", { password: "short" })).status, 400);
  const student = await register("student@example.test");
  assert.equal(student.status, 200); assert.equal(student.json.user.role, "student");
  assert.equal((await register("student@example.test")).status, 409, "Duplicate registration must not replace an existing account");
  assert.equal(student.json.user.status, "active"); assert.equal(student.json.user.coachId, null);
  assert(student.json.csrfToken); assert(cookieOf(student));
  assert(student.headers["set-cookie"][0].includes("HttpOnly; SameSite=Lax"));
  assert(!student.headers["set-cookie"][0].includes("Max-Age="));
  assert(!student.text.includes("scrypt") && !student.text.includes("passwordHash"));
  const studentCookie = cookieOf(student), studentCsrf = student.json.csrfToken;
  const token = studentCookie.split("=")[1];
  const hash = createHash("sha256").update(token).digest("hex");
  assert.equal(server.productStore.findSession(token), null);
  assert.equal(server.productStore.findSession(hash).userId, student.json.user.id);
  assert.equal(server.productStore.findSession(hash).csrfToken, undefined);
  assert.equal((await request(server, "/api/auth/session", { cookie: "icecoach_session=" + "A".repeat(43) })).json.user, null);
  const session = await request(server, "/api/auth/session?access=full&role=admin", { cookie: studentCookie, origin: false });
  assert.equal(session.json.user.role, "student"); assert.equal(session.json.csrfToken, studentCsrf);
  assert.equal((await request(server, "/api/commands", { method: "POST", body: {}, cookie: studentCookie })).status, 403);
  assert.equal((await request(server, "/api/commands", { method: "POST", body: {}, cookie: studentCookie, csrf: "wrong" })).status, 403);
  assert.equal((await request(server, "/api/commands", { method: "POST", body: {}, cookie: studentCookie, csrf: studentCsrf })).status, 501);
  assert.equal((await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password }, cookie: studentCookie })).status, 403, "Session-authenticated login must also validate CSRF");
  const coach = await register("coach@example.test", "coach");
  assert.equal(coach.status, 200); assert.equal(coach.json.user.status, "pending");
  assert(coach.json.user.coachId.startsWith("coach-"));
  assert.equal((await login("unknown@example.test")).status, 401);
  const wrong = await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password: "wrong-but-long-enough" } });
  assert.equal(wrong.status, 401);
  assert.equal((await login("unknown2@example.test")).json.message, wrong.json.message);
  assert.equal((await login("student@example.test", { remember: "true" })).status, 400);
  const remembered = await login("student@example.test", { remember: true });
  assert(remembered.headers["set-cookie"][0].includes("Max-Age=2592000"));
  const second = await login("student@example.test");
  assert.notEqual(cookieOf(second), studentCookie);
  const rotated = await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password }, cookie: studentCookie, csrf: studentCsrf });
  assert.equal(rotated.status, 200); assert.notEqual(cookieOf(rotated), studentCookie);
  assert.equal((await request(server, "/api/auth/session", { cookie: studentCookie })).json.user, null);
  const changed = await request(server, "/api/auth/change-password", { method: "POST", body: { currentPassword: password, newPassword: "ChangedPassword2026!" }, cookie: cookieOf(second), csrf: second.json.csrfToken });
  assert.equal(changed.status, 200);
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(remembered) })).json.user, null);
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(second) })).json.user, null);
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(rotated) })).json.user, null);
  assert.equal((await login("student@example.test")).status, 401);
  const current = await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password: "ChangedPassword2026!" } });
  assert.equal(current.status, 200);
  const privilegeAttempt = await request(server, "/api/auth/change-password", { method: "POST", body: { currentPassword: "ChangedPassword2026!", newPassword: password, userId: coach.json.user.id }, cookie: cookieOf(current), csrf: current.json.csrfToken });
  assert.equal(privilegeAttempt.status, 400);
  const invalidCurrent = await request(server, "/api/auth/change-password", { method: "POST", body: { currentPassword: "wrong", newPassword: password }, cookie: cookieOf(current), csrf: current.json.csrfToken });
  // A wrong current password must not look like an expired session (401) to the client.
  assert.equal(invalidCurrent.status, 403); assert.equal(invalidCurrent.json.code, "invalid-current-password");
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(current) })).json.user?.id, current.json.user.id);
  const loggedOut = await request(server, "/api/auth/logout", { method: "POST", body: {}, cookie: cookieOf(current), csrf: current.json.csrfToken });
  assert.equal(loggedOut.json.user, null); assert(loggedOut.headers["set-cookie"][0].includes("Max-Age=0"));
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(current) })).json.user, null);
  assert.equal((await request(server, "/api/auth/logout", { method: "POST", body: {} })).status, 200);
  assert.equal((await request(server, "/api/auth/change-password", { method: "POST", body: { currentPassword: password, newPassword: password } })).status, 401);
  assert.equal((await request(server, "/api/auth/recover", { method: "POST", body: { email: "student@example.test" } })).status, 501);
  assert.equal((await request(server, "/api/auth/session", { cookie: "icecoach_session=forged-token" })).json.user, null);
  server.productStore.updateUser(coach.json.user.id, { status: "suspended" });
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(coach) })).json.user, null);
  assert.equal((await login("coach@example.test")).status, 401);
  server.productStore.updateUser(coach.json.user.id, { status: "active" });
  const coachActive = await login("coach@example.test");
  assert.equal(coachActive.status, 200);
  now = new Date(now.getTime() + 12 * 3600_000 + 1);
  assert.equal((await request(server, "/api/auth/session", { cookie: cookieOf(coachActive) })).json.user, null);
  const coachRestart = await login("coach@example.test");
  const durableCookie = cookieOf(coachRestart);
  await stop(server);
  server = await start();
  assert.equal((await request(server, "/api/auth/session", { cookie: durableCookie })).json.user.id, coach.json.user.id, "Sessions survive a real server/DB restart");
  server.productStore.updateUser(coach.json.user.id, { role: "student", coachId: null });
  assert.equal((await request(server, "/api/auth/session", { cookie: durableCookie })).json.user, null, "Role identity changes revoke existing sessions");
  // Product realpath guard closes both file and directory-index symlink escapes.
  const secret = path.join(temporary, "private.html"); fs.writeFileSync(secret, "private database data");
  fs.symlinkSync(secret, path.join(staticLinks, "escape.html"));
  fs.mkdirSync(path.join(staticLinks, "directory"));
  fs.symlinkSync(secret, path.join(staticLinks, "directory", "index.html"));
  const prefix = "/tests/" + path.basename(staticLinks);
  assert.equal((await request(server, `${prefix}/escape.html`, { origin: false })).status, 404);
  assert.equal((await request(server, `${prefix}/directory/`, { origin: false })).status, 404);
  assert.equal((await request(server, "/server/product/store.mjs")).status, 404);
  assert.equal((await request(server, "/.env")).status, 404);
  assert.equal((await request(server, "/coach/", { origin: false })).status, 200);
  assert.equal((await request(server, "/coach/", { method: "HEAD", origin: false })).text, "");
  assert.equal((await request(server, "/missing-test-file.html")).status, 404);
  const missingHead = await request(server, "/missing-test-file.html", { method: "HEAD" });
  assert.equal(missingHead.status, 404);
  assert.equal(missingHead.text, "");
  assert.deepEqual((await request(server, "/api/scheduling/status")).json, { configured: false });
  await stop(server);
  // The injected handler proves identity/body plumbing without implementing B's business.
  server = await start({ businessHandler: async ({ req, res, url, user, session, store }) => {
    if (url.pathname !== "/api/test/identity") return false;
    if (req.method === "POST") {
      const body = await readJsonBody(req);
      return store.transaction(() => {
        const authoritative = store.findUserById(user.id);
        if (authoritative.status !== "active" || authoritative.role !== "admin") throw new ProductError(403, "role", "管理员权限不足。");
        sendJson(res, 200, { id: authoritative.id, payload: body, sessionUserId: session.userId });
        return true;
      });
    }
    sendJson(res, 200, { role: user?.role ?? null }); return true;
  } });
  const studentCurrent = await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password: "ChangedPassword2026!" } });
  const denied = await request(server, "/api/test/identity?role=admin", { method: "POST", body: { role: "admin", userId: "spoof" }, cookie: cookieOf(studentCurrent), csrf: studentCurrent.json.csrfToken });
  assert.equal(denied.status, 403);
  const admin = server.productStore.createUser({ email: "admin@example.test", name: "Admin", role: "admin", passwordHash: await hashPassword(password) });
  const adminLogin = await login("admin@example.test");
  const allowed = await request(server, "/api/test/identity", { method: "POST", body: { verified: true }, cookie: cookieOf(adminLogin), csrf: adminLogin.json.csrfToken });
  assert.equal(allowed.status, 200); assert.equal(allowed.json.id, admin.id); assert.deepEqual(allowed.json.payload, { verified: true });
  assert.equal(allowed.json.sessionUserId, admin.id);
  assert.equal((await request(server, "/api/test/identity", { origin: false })).json.role, null);
  server.productStore.updateUser(admin.id, { status: "suspended" });
  assert.equal((await request(server, "/api/test/identity", { method: "POST", body: {}, cookie: cookieOf(adminLogin), csrf: adminLogin.json.csrfToken })).status, 401);
  await stop(server);
  // A suspend/credential change during asynchronous scrypt cannot issue a stale session.
  server = await start();
  const raceUser = server.productStore.createUser({ email: "race@example.test", name: "Race", role: "student", passwordHash: await hashPassword(password) });
  const raceLogin = login("race@example.test");
  await new Promise(resolve => setTimeout(resolve, 20));
  server.productStore.updateUser(raceUser.id, { status: "suspended" });
  assert.equal((await raceLogin).status, 401);
  server.productStore.updateUser(raceUser.id, { status: "active" });
  const raceSession = await login("race@example.test");
  const raceChange = request(server, "/api/auth/change-password", { method: "POST", body: { currentPassword: password, newPassword: "NewRacePassword2026!" }, cookie: cookieOf(raceSession), csrf: raceSession.json.csrfToken });
  await new Promise(resolve => setTimeout(resolve, 20));
  server.productStore.updateUser(raceUser.id, { status: "suspended" });
  assert.equal((await raceChange).status, 401);
  await stop(server);
  // Durable rate counter remains effective when the server is reopened.
  server = await start({ authOptions: { rateLimits: { loginAccount: 2, loginIp: 100 } } });
  now = new Date(now.getTime() + 3600_000);
  assert.equal((await login("throttle@example.test")).status, 401);
  assert.equal((await login("throttle@example.test")).status, 401);
  const limited = await login("throttle@example.test");
  assert.equal(limited.status, 429); assert(limited.headers["retry-after"]);
  await stop(server);
  server = await start({ authOptions: { rateLimits: { loginAccount: 2, loginIp: 100 } } });
  assert.equal((await login("throttle@example.test")).status, 429);
  now = new Date(now.getTime() + 901_000);
  assert.equal((await login("throttle@example.test")).status, 401);
  await stop(server);
  // Explicit HTTPS public origin adds Secure cookies and rejects aliases/foreign hosts.
  server = await start({ publicOrigin: "https://product.example.test" });
  const secureLogin = await request(server, "/api/auth/login", { method: "POST", body: { email: "student@example.test", password: "ChangedPassword2026!" }, origin: "https://product.example.test", headers: { Host: "product.example.test" } });
  assert.equal(secureLogin.status, 200); assert(secureLogin.headers["set-cookie"][0].includes("; Secure"));
  assert.equal((await request(server, "/api/auth/session", { origin: false })).status, 421);
  console.log(`Product foundation ${dispatch ? "listener-dispatch (NO SOCKET)" : "actual HTTP loopback"} PASS: auth/CSRF, identities/revocation/password/expiry/restart/rate limits, JSON/Host injection, symlink DB isolation, static/legacy adapters and handler composition.`);
} finally {
  for (const instance of activeServers) {
    if (instance.listening) await stop(instance); else instance.closeProductStore();
  }
  fs.rmSync(staticLinks, { recursive: true, force: true });
  fs.rmSync(temporary, { recursive: true, force: true });
}
