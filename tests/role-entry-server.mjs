import { dispatchRequest } from './fixtures/native-http.mjs';
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { hashPassword } from "../server/product/auth.mjs";
import { createProductApi } from "./fixtures/native-http.mjs";

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "role-entry-server-"));
const root = path.join(temporary, ".operator-parent", "site");
const databasePath = path.join(temporary, "owned.sqlite");
const dispatch = process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === "dispatch";
const now = new Date("2035-01-08T12:00:00Z");
const password = "SyntheticRolePassword2026!";
const roles = ["student", "coach", "admin"];
const results = [];
const failures = [];
let server;
let inspector;
let issued = 0;
let caseInsensitive;

async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false }); failures.push({ name, error: error.message }); }
}
async function write(relative, text) {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}
const cookieOf = response => response.headers["set-cookie"]?.[0]?.split(";")[0];
function request(route, { method = "GET", body, cookie, csrf, headers = {} } = {}) {
  const port = server.address()?.port || 4174;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const values = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`,
    ...(payload === undefined ? {} : { "content-type": "application/json" }),
    ...(cookie ? { cookie } : {}), ...(csrf ? { "x-csrf-token": csrf } : {}), ...headers };
  if (dispatch) return new Promise((resolve, reject) => {
    const req = Readable.from(payload === undefined ? [] : [payload]);
    Object.assign(req, { method, url: route, headers: values, socket: { localPort: port, remoteAddress: "127.0.0.1" } });
    req.on("error", reject);
    const responseHeaders = {};
    const res = {
      headersSent: false,
      setHeader(key, value) { responseHeaders[key.toLowerCase()] = key.toLowerCase() === "set-cookie" ? [value] : value; },
      writeHead(status, entries = {}) { this.status = status; this.headersSent = true; for (const [key, value] of Object.entries(entries)) this.setHeader(key, value); },
      end(value = "") {
        const text = String(value); let json;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: this.status, headers: responseHeaders, text, json });
      },
    };
    dispatchRequest(server, req, res);
  });
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers: values }, res => {
      let text = "";
      res.setEncoding("utf8"); res.on("data", chunk => { text += chunk; });
      res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on("error", reject); req.end(payload);
  });
}
const login = (email, entryRole, options = {}) => request("/api/auth/login", { method: "POST", ...options,
  body: { email, password, ...(entryRole === undefined ? {} : { entryRole }), ...options.body } });
const sessionCount = () => inspector.prepare("SELECT count(*) AS count FROM sessions").get().count;

try {
  await write("admin/index.html", "SYNTHETIC_ADMIN_HTML");
  await write("admin/reports/index.html", "SYNTHETIC_ADMIN_REPORT");
  await write("admin/login/index.html", "PUBLIC_ADMIN_LOGIN");
  await write("js/admin/app.js", "export const publicSource = true;");
  await write("css/admin.css", "body { color: green; }");
  await write("student/index.html", "PUBLIC_TIMETABLE_SHELL");
  await fs.mkdir(path.join(root, "assets"));
  for (const [alias, target] of [["admin.html", "admin/index.html"], ["admin-directory", "admin"], ["admin-report", "admin/reports"], ["login.html", "admin/login/index.html"]]) {
    await fs.symlink(path.join(root, target), path.join(root, "assets", alias));
  }
  const code = (await build({ entryPoints: ["server/product/http.mjs"], bundle: true, write: false, platform: "node", format: "esm", plugins: [{
    name: "owned-static-root",
    setup(builder) {
      builder.onLoad({ filter: /[/\\]server[/\\]product[/\\]database-path\.mjs$/ }, async ({ path: file }) => ({
        contents: (await fs.readFile(file, "utf8")).replace(/export const staticRoot = [^;]+;/, `export const staticRoot = ${JSON.stringify(root)};`), loader: "js",
      }));
    },
  }] })).outputFiles[0].text;
  const { createProductServer } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  server = createProductServer({ databasePath, clock: () => new Date(now), businessHandler: createProductApi(),
    authOptions: { rateLimits: { loginIp: 500, loginAccount: 100, registerIp: 100 } } });
  if (!dispatch) await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const store = server.productStore;
  const passwordHash = await hashPassword(password);
  const users = Object.fromEntries(roles.map(role => [role, store.createUser({ email: `${role}@fixture.test`, name: `Synthetic ${role}`, role, passwordHash, coachId: role === "coach" ? "actual-coach" : null })]));
  const pending = store.createUser({ email: "pending@fixture.test", name: "Pending", role: "coach", coachId: "pending-coach", status: "pending", passwordHash });
  const suspended = store.createUser({ email: "suspended@fixture.test", name: "Suspended", role: "coach", coachId: "suspended-coach", status: "suspended", passwordHash });
  inspector = new DatabaseSync(databasePath, { readOnly: true });
  const createSession = store.createSession;
  store.createSession = value => { issued++; return createSession(value); };
  const signed = {};
  for (const role of roles) {
    const response = await login(users[role].email); // unchanged legacy API supplies independent setup
    assert.equal(response.status, 200); signed[role] = { cookie: cookieOf(response), csrf: response.json.csrfToken };
    await check(`legacy login ${role} remains valid`, async () => assert.equal((await request("/api/auth/session", signed[role])).json.user.id, users[role].id));
  }
  for (const actual of roles) for (const entry of roles) await check(`credentials ${actual} through ${entry}`, async () => {
    const count = sessionCount(), before = issued;
    const response = await login(users[actual].email, entry);
    assert.equal(response.status, actual === entry ? 200 : 409);
    if (actual === entry) {
      assert.equal(response.json.user.role, actual); assert(cookieOf(response)); assert.equal(issued, before + 1);
    } else {
      assert.equal(response.json.code, "role-mismatch"); assert.deepEqual(response.json.details, { role: actual });
      assert.deepEqual(Object.keys(response.json).sort(), ["code", "details", "message", "ok"]);
      assert.equal(response.headers["set-cookie"], undefined); assert.equal(issued, before); assert.equal(sessionCount(), count);
      assert(!/\/admin|https?:|csrf|token/i.test(response.text));
    }
  });
  for (const entry of roles) for (const email of [users.student.email, "unknown@fixture.test", suspended.email]) await check(`generic credential rejection ${entry}/${email}`, async () => {
    const before = issued, count = sessionCount();
    const response = await login(email, entry, { body: { password: "IncorrectPassword2026!" } });
    assert.equal(response.status, 401); assert.equal(response.json.code, "invalid-credentials");
    assert.deepEqual(Object.keys(response.json).sort(), ["code", "message", "ok"]);
    assert.equal(response.headers["set-cookie"], undefined); assert.equal(issued, before); assert.equal(sessionCount(), count);
  });
  for (const invalid of [null, "", "Admin", "root", 1, true, {}, []]) await check(`invalid entryRole ${JSON.stringify(invalid)}`, async () => {
    const before = issued;
    assert.equal((await login(users.student.email, invalid)).status, 400); assert.equal(issued, before);
  });
  for (const actual of roles) await check(`existing ${actual} cookie survives wrong entrance and missing CSRF`, async () => {
    const entry = roles.find(role => role !== actual);
    const count = sessionCount(), before = issued;
    const denied = await login(users[actual].email, entry, signed[actual]);
    assert.equal(denied.status, 409); assert.equal(denied.headers["set-cookie"], undefined);
    assert.equal(sessionCount(), count); assert.equal(issued, before);
    const session = await request("/api/auth/session", signed[actual]);
    assert.equal(session.json.user.id, users[actual].id); assert.equal(session.json.csrfToken, signed[actual].csrf);
    const csrfDenied = await login(users[actual].email, actual, { cookie: signed[actual].cookie });
    assert.equal(csrfDenied.status, 403); assert.equal(csrfDenied.json.code, "csrf"); assert.equal(issued, before);
  });
  for (const current of roles) await check(`cross-account wrong entrance preserves ${current} cookie`, async () => {
    const target = roles.find(role => role !== current), before = issued, count = sessionCount();
    const response = await login(users[target].email, current, signed[current]);
    assert.equal(response.status, 409); assert.deepEqual(response.json.details, { role: target });
    assert.equal(response.headers["set-cookie"], undefined); assert.equal(issued, before); assert.equal(sessionCount(), count);
    const session = await request("/api/auth/session", signed[current]);
    assert.equal(session.json.user.id, users[current].id); assert.equal(session.json.csrfToken, signed[current].csrf);
  });
  await check("pending coach login and suspended generic rejection", async () => {
    const response = await login(pending.email, "coach"); assert.equal(response.status, 200); assert.equal(response.json.user.status, "pending");
    assert.equal((await login(pending.email, "student")).status, 409);
    const denied = await login(suspended.email, "coach"); assert.equal(denied.status, 401); assert.equal(denied.json.code, "invalid-credentials"); assert.equal(denied.json.details, undefined);
  });
  for (const change of [{ status: "suspended" }, { passwordHash: await hashPassword("DifferentSyntheticPassword2026!") }, { role: "admin" }]) {
    await check(`async credential recheck ${Object.keys(change)[0]}`, async () => {
      const race = store.createUser({ email: `race-${results.length}@fixture.test`, name: "Race", role: "student", passwordHash });
      const find = store.findUserByEmail, before = issued;
      store.findUserByEmail = email => { const found = find(email); if (email === race.email) queueMicrotask(() => store.updateUser(race.id, change)); return found; };
      let response;
      try { response = await login(race.email, "student"); } finally { store.findUserByEmail = find; }
      assert.equal(response.status, 401); assert.equal(response.json.code, "invalid-credentials");
      assert.equal(response.json.details, undefined); assert.equal(issued, before); assert.equal(response.headers["set-cookie"], undefined);
    });
  }
  try { await fs.stat(path.join(root, "ADMIN/INDEX.HTML")); caseInsensitive = true; }
  catch (error) { if (error.code !== "ENOENT") throw error; caseInsensitive = false; }
  const adminRoutes = ["/admin", "/admin/", "/admin//index.html", "/admin/index.html", "/admin/reports/", "/assets/admin.html", "/assets/admin-directory/", "/assets/admin-directory/index.html", "/assets/admin-report/", "/%61dmin/index.html", "/admin%2findex.html", "/assets/%61dmin.html"];
  if (caseInsensitive) adminRoutes.push("/ADMIN/INDEX.HTML", "/ASSETS/ADMIN.HTML");
  for (const route of adminRoutes) for (const role of [null, ...roles]) for (const method of ["GET", "HEAD"]) await check(`management HTML ${method} ${route} ${role || "anonymous"}`, async () => {
    const response = await request(route, { method, ...signed[role] });
    assert.equal(response.status, role === "admin" ? 200 : role ? 403 : 401);
    assert.equal(response.headers["cache-control"], "no-store");
    if (role !== "admin") assert(!/\/admin|login|SYNTHETIC_ADMIN|stack/i.test(response.text));
    if (method === "HEAD") assert.equal(response.text, "");
    else if (role === "admin") assert(response.text.startsWith("SYNTHETIC_ADMIN"));
  });
  for (const route of ["/admin/login", "/admin/login/", "/admin/login/index.html", "/assets/login.html", "/js/admin/app.js", "/css/admin.css", "/student/"]) for (const method of ["GET", "HEAD"]) await check(`public resource ${method} ${route}`, async () => {
    const response = await request(route, { method }); assert.equal(response.status, 200); assert.equal(response.headers["cache-control"], "no-cache");
    if (method === "HEAD") assert.equal(response.text, "");
  });
  await check("current admin role/status rechecked on next HTML request", async () => {
    assert.equal((await request("/admin/", signed.admin)).status, 200);
    store.updateUser(users.admin.id, { role: "student" });
    assert.equal((await request("/admin/index.html", signed.admin)).status, 401, "Role change revokes the prior session");
    const ordinary = await login(users.admin.email, "student");
    assert.equal(ordinary.status, 200);
    assert.equal((await request("/admin/index.html", { cookie: cookieOf(ordinary) })).status, 403);
    store.updateUser(users.admin.id, { role: "admin", status: "pending" });
    const inactive = await login(users.admin.email);
    assert.equal(inactive.status, 200);
    assert.equal((await request("/admin/index.html", { cookie: cookieOf(inactive) })).status, 403);
    store.updateUser(users.admin.id, { status: "suspended" });
    assert.equal((await request("/admin/index.html", signed.admin)).status, 401);
    store.updateUser(users.admin.id, { status: "active" });
    const restored = await login(users.admin.email); assert.equal(restored.status, 200);
    signed.admin = { cookie: cookieOf(restored), csrf: restored.json.csrfToken };
    assert.equal((await request("/admin/index.html", signed.admin)).status, 200);
  });
  await check("public bootstrap/profile allowlists and API management authority remain independent", async () => {
    const workspace = store.readWorkspace();
    workspace.data.coachProfiles["actual-coach"] = { name: "Public synthetic", rate: 60, basePriceUnitMinutes: 30, servedRinks: ["Synthetic rink"], homeRink: "Synthetic rink", lessonOptions: [{ id: "L", name: "Lesson", duration: 30, price: 60 }], privateCanary: "NEVER_PUBLIC" };
    workspace.data.rinks = [{ id: "R", name: "Synthetic rink", active: true }];
    workspace.data.rinkPermissions = [{ id: "G", coachId: "actual-coach", rinkId: "R", status: "approved" }];
    workspace.data.studentProfiles = { [users.student.id]: { safetyNote: "NEVER_PUBLIC" } };
    workspace.data.freestyleSessions = [{ id: "F", rinkId: "R", date: "2035-01-08", start: "07:00", end: "10:00", name: "Synthetic session", active: true }];
    workspace.data.slots = [
      { id: "near", coachId: "actual-coach", date: "2035-01-08", start: "07:00", end: "08:00", location: "Synthetic rink", booked: false },
      { id: "later", coachId: "actual-coach", date: "2035-01-08", start: "09:00", end: "10:00", location: "Synthetic rink", booked: false },
      { id: "booking", coachId: "actual-coach", studentUserId: users.student.id, date: "2035-01-09", start: "09:00", end: "09:30", location: "Synthetic rink", booked: true, lessonPrice: 73, student: { name: "NEVER_PUBLIC" } }];
    store.transaction(() => store.writeWorkspace({ expectedRevision: workspace.revision, data: workspace.data }));
    const anonymous = await request("/api/bootstrap");
    assert.equal(anonymous.status, 200); assert.equal(anonymous.json.user, null);
    assert.deepEqual(anonymous.json.data.slots, []); assert.deepEqual(anonymous.json.data.coachProfiles, {});
    assert(anonymous.json.data.availability.length > 0, "Anonymous3h assertion must exercise actual offers");
    assert(anonymous.json.data.availability.every(row => Object.keys(row).sort().join() === "date,end,hasOpenSlot,start"));
    assert(anonymous.json.data.availability.every(row => row.date === "2035-01-08" && row.start >= "07:00" && row.end <= "08:00"), "Only configured-zone next3h flags, not later supply");
    for (const role of roles) {
      const publicProfile = await request("/api/coaches/actual-coach/public", signed[role]);
      assert.equal(publicProfile.status, 200); assert(!/NEVER_PUBLIC|passwordHash|csrfToken/.test(publicProfile.text));
      const unchanged = await request("/api/auth/session", signed[role]);
      assert.equal(unchanged.json.user.id, users[role].id); assert.equal(unchanged.json.csrfToken, signed[role].csrf);
    }
    const profile = await request("/api/coaches/actual-coach/public"); assert.equal(profile.status, 200);
    assert(!/NEVER_PUBLIC|passwordHash|csrfToken/.test(profile.text)); assert(!anonymous.text.includes("NEVER_PUBLIC"));
    for (const role of [null, "student", "coach", "admin"]) {
      const original = store.readWorkspace();
      const body = { id: `permission-${role}`, expectedRevision: original.revision, type: "admin-update-user", payload: { userId: pending.id, changes: { status: "active" } } };
      const response = await request("/api/commands", { method: "POST", ...signed[role], body, headers: { "idempotency-key": body.id } });
      assert.equal(response.status, role === "admin" ? 200 : role ? 403 : 401);
      if (role !== "admin") assert.deepEqual(store.readWorkspace(), original);
    }
    assert.equal(store.findUserById(pending.id).status, "active");
    const count = store.listUsers().length;
    const refused = await request("/api/auth/register", { method: "POST", body: { name: "No escalation", email: "no-admin@fixture.test", password, role: "admin" } });
    assert.equal(refused.status, 400); assert.equal(store.listUsers().length, count);
    for (const role of ["student", "coach"]) {
      const response = await request("/api/auth/register", { method: "POST", body: { name: "Allowed", email: `registered-${role}@fixture.test`, password, role } });
      assert.equal(response.status, 200); assert.equal(response.json.user.role, role); assert.equal(response.json.user.status, role === "coach" ? "pending" : "active");
    }
  });
  assert.deepEqual(failures, [], "Role entrance and canonical management HTML contracts");
  console.log(`Role entry server PASS: ${results.length} checks; actual SQLite/auth/business/FS + ${dispatch ? "listener dispatch NO TCP" : "actual loopback HTTP"}; role matrix, no replacement, async credential recheck, canonical HTML guard, public/API isolation.`);
} finally {
  inspector?.close();
  if (server?.listening) { server.closeIdleConnections(); await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  else server?.closeProductStore();
  if (process.env.ROLE_ENTRY_SERVER_REPORT) await fs.writeFile(process.env.ROLE_ENTRY_SERVER_REPORT, JSON.stringify({ transport: dispatch ? "dispatch NO TCP" : "loopback HTTP", caseInsensitive, results, failedNames: failures.map(row => row.name) }, null, 2) + "\n");
  await fs.rm(temporary, { recursive: true, force: true });
}
