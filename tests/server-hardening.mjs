import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setup, date, now } from "./product-domain-support/fixture.mjs";
import { createProductServer } from "../server/product/http.mjs";
import { createProductApi } from "../server/product/product-api.mjs";
import { createDevServer } from "../server/dev-server.mjs";
import { classifyStaticFile, isPrivateSegment } from "../server/static-protection.mjs";
import { openProductStore } from "../server/product/store.mjs";
import { createAuthService, hashPassword } from "../server/product/auth.mjs";
import { createServiceOperations } from "../js/service/operations.js";
import { formatCancellationLead } from "../js/domain/booking-policy.mjs";

const error = (fn, code) => assert.throws(fn, e => e.code === code, code);

// Booking start must be the open range start, a session start or on the 15-minute grid.
{
  const { command, store } = setup();
  error(() => command("s1", "book", { slotId: "open1", lessonId: "l30", start: "10:07" }), "start-grid");
  const booked = command("s1", "book", { slotId: "open1", lessonId: "l30", start: "10:15" });
  assert.equal(store.readWorkspace().data.slots.find(row => row.id === booked.result.bookingId).start, "10:15");
}

// Recent receipts replay exactly; compacted receipts reproject current facts.
{
  const { command, store } = setup();
  const first = command("s1", "book", { slotId: "open1", lessonId: "l30" }, { id: "same" });
  assert.deepEqual(command("s1", "book", { slotId: "open1", lessonId: "l30" }, { id: "same", revision: first.revision - 1 }), first, "Recent replay is the exact committed response");
  command("s2", "waitlist-subscribe", { coachId: "coach1", date, start: "18:00", end: "19:00" });
  const getReceipt = store.getReceipt;
  store.getReceipt = (actorId, key) => { const row = getReceipt(actorId, key); if (row) delete row.response.data; return row; };
  const later = command("s1", "book", { slotId: "open1", lessonId: "l30" }, { id: "same", revision: first.revision - 1 });
  assert.equal(later.result.bookingId, first.result.bookingId);
  assert.equal(later.committedRevision, first.revision);
  assert.equal(later.revision, store.readWorkspace().revision, "Replay data and revision describe the same snapshot");
  assert(later.data.waitlist.length === 0 && later.data.slots.some(row => row.id === first.result.bookingId));
}
{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "server-hardening-receipts-"));
  const store = openProductStore({ databasePath: path.join(temp, "r.sqlite") });
  try {
    const user = store.createUser({ email: "r@test.local", name: "R", role: "student", passwordHash: await hashPassword("correct-horse-battery") });
    store.transaction(() => { for (let i = 0; i < 25; i++) { store.putReceipt({ actorId: user.id, key: `k${i}`, fingerprint: "f", response: { ok: true, revision: i, result: {}, data: { big: "x".repeat(1000) } } }); store.compactReceipts(user.id, 3); } });
    for (let i = 0; i < 25; i++) assert.equal(Object.hasOwn(store.getReceipt(user.id, `k${i}`).response, "data"), i >= 22, `receipt ${i}`);
    assert.equal(store.getReceipt(user.id, "k0").response.revision, 0, "Compaction keeps the outcome");
  } finally { store.close(); fs.rmSync(temp, { recursive: true, force: true }); }
}

// Open negotiations per student are capped.
{
  const { command } = setup();
  const proposal = (start = "13:00", end = "13:30") => ({ date, start, end, location: "A", lessonId: "l30", price: 50 });
  command("s2", "create-request", { coachId: "coach1", proposal: proposal() });
  for (let index = 0; index < 20; index++) command("s1", "create-request", { coachId: "coach1", proposal: { ...proposal(), price: 50 + index } });
  error(() => command("s1", "create-request", { coachId: "coach1", proposal: { ...proposal(), price: 99 } }), "request-limit");
}

// Field type validation for admin and coach commands.
{
  const { command, store } = setup();
  error(() => command("a1", "admin-update-rink", { rink: { id: 123, name: "N" } }), "invalid");
  error(() => command("a1", "admin-update-rink", { rink: { name: "N", address: { street: 1 } } }), "invalid");
  command("a1", "admin-update-rink", { rink: { name: "N", address: "1 Main" } });
  for (const bad of [{ price: true }, { price: "" }, { name: { x: 1 } }, { title: 5 }, { id: 7 }]) {
    error(() => command("a1", "admin-import-sessions", { sessions: [{ rinkId: "rink-a", date, start: "08:00", end: "09:00", ...bad }] }), "invalid");
  }
  command("a1", "admin-import-sessions", { sessions: [{ id: "", rinkId: "rink-a", date, start: "08:00", end: "09:00", price: "12", name: "Morning" }] });
  error(() => command("s1", "waitlist-subscribe", { coachId: "coach1", date, start: "18:00", end: "19:00", location: { evil: 1 } }), "invalid");
  error(() => command("c1", "create-unavailable", { date, start: "18:00", end: "19:00", note: { a: 1 } }), "invalid");
  command("c1", "create-unavailable", { date, start: "18:00", end: "19:00", note: "dentist" });
  assert.equal(store.readWorkspace().data.blockedExceptions.at(-1).note, "dentist");
  const saved = store.readWorkspace().data.coachProfiles.coach1;
  const save = profile => command("c1", "save-profile", { profile: { ...saved, ...profile } });
  error(() => save({ specialties: [{ evil: 1 }] }), "profile");
  error(() => save({ teachingDisciplines: "singles" }), "profile");
  error(() => save({ skatingStartYear: "abc" }), "profile");
  error(() => save({ coachingStartYear: 1800 }), "profile");
  save({ specialties: ["jumps"], teachingDisciplines: ["singles"], skatingStartYear: 2001, coachingStartYear: null });
}

// Product decision (Hazel, 2026-12-17): coaches may edit a student's booking
// without consent, and every change is logged on the booking and in audit.
{
  const { command, store, service } = setup();
  const { bookingId } = command("s1", "book", { slotId: "open1", lessonId: "l30", start: "09:00", note: "mine" }).result;
  command("c1", "modify-booking", { bookingId, attendeeName: "Kid", note: "coach note" });
  const free = store.readWorkspace().data.slots.find(row => !row.booked && row.coachId === "coach1" && row.date === date && row.start === "11:00");
  const moved = command("c1", "modify-booking", { bookingId, slotId: free.id, start: "11:00" });
  const booking = store.readWorkspace().data.slots.find(row => row.id === bookingId);
  assert.equal(booking.start, "11:00"); assert.equal(booking.student.note, "coach note");
  assert.equal(booking.changeLog.length, 2);
  assert.deepEqual(booking.changeLog[0], { at: booking.changeLog[0].at, actorId: "c1", actorRole: "coach", actorName: "Real Coach", fields: ["attendeeName", "note"], before: { attendeeName: "One", note: "mine" }, after: { attendeeName: "Kid", note: "coach note" } });
  assert.deepEqual(booking.changeLog[1].before, { start: "09:00", end: "09:30" });
  assert.deepEqual(booking.changeLog[1].after, { start: "11:00", end: "11:30" });
  const audit = store.inspect().audit.filter(row => row.action === "modify-booking");
  assert.equal(audit.length, 2); assert.deepEqual(audit[1].details.change, booking.changeLog[1]);
  const studentView = service.bootstrap(store.findUserById("s1")).data.slots.find(row => row.id === bookingId);
  assert.deepEqual(studentView.changeLog, booking.changeLog, "The student sees who changed the booking");
  command("c1", "undo-booking", { token: moved.result.undoToken });
  assert.equal(store.inspect().audit.filter(row => row.action === "modify-booking").length, 2, "Audit survives an undo");
  const unchanged = command("s1", "modify-booking", { bookingId, note: "coach note" });
  assert(unchanged.ok); assert.equal(store.readWorkspace().data.slots.find(row => row.id === bookingId).changeLog.length, 1, "No-op edits add no entry");
}

// Product decision (Hazel, 2026-12-17): a coach demoted to student keeps the
// coach identity; promoting back reuses it and no one else can claim it.
{
  const { command, store, service } = setup();
  command("a1", "admin-update-user", { userId: "c1", changes: { role: "student" } });
  assert.equal(store.findUserById("c1").role, "student");
  assert.equal(store.findUserById("c1").coachId, "coach1", "Demotion keeps the coach identity");
  // Dual identity: still takes bookings as a coach, books other coaches as a student.
  const offers = service.availability(store.findUserById("s1"), { coachId: "coach1", date }, now).slots;
  assert(offers.length > 0, "A demoted coach's open time stays visible to students");
  assert(service.bootstrap(store.findUserById("s1"), now).data.coachProfiles.coach1, "and listed as a coach");
  const taught = command("s1", "book", { slotId: "open1", lessonId: "l30", start: "09:00" }).result.bookingId;
  assert.equal(store.readWorkspace().data.slots.find(row => row.id === taught).coachId, "coach1");
  error(() => command("c1", "book", { slotId: store.readWorkspace().data.slots.find(row => !row.booked && row.coachId === "coach1").id, lessonId: "l30" }), "self-booking");
  error(() => command("c1", "book", { slotId: "open2", lessonId: "l30", start: "09:00" }), "student-conflict");
  command("c1", "book", { slotId: "open2", lessonId: "l30", start: "10:00" });
  // One person cannot be in two lessons: taking a lesson blocks their teaching.
  const freeAt = (coachId, start) => store.readWorkspace().data.slots.find(row => !row.booked && row.coachId === coachId && row.start === start)?.id;
  assert(!service.availability(store.findUserById("s2"), { coachId: "coach1", date }, now).slots.some(row => row.start < "10:30" && row.end > "10:00"), "Their student lesson hides their own teaching time");
  error(() => command("s2", "book", { slotId: freeAt("coach1", "10:00"), lessonId: "l30", start: "10:00" }), "coach-conflict");
  // Negotiations: creation, counter-proposal and acceptance all check both roles.
  const proposal = start => ({ date, start, end: start.replace(":00", ":30"), location: "A", lessonId: "l30", price: 50 });
  error(() => command("c1", "create-request", { coachId: "coach2", proposal: proposal("09:00") }), "student-conflict");
  const requestId = command("c1", "create-request", { coachId: "coach2", proposal: proposal("13:00") }).result.requestId;
  error(() => command("c2", "propose-request", { requestId, proposal: proposal("09:00") }), "student-conflict");
  command("s2", "book", { slotId: freeAt("coach1", "13:00"), lessonId: "l30", start: "13:00" });
  error(() => command("c2", "accept-request", { requestId, proposalVersion: 1 }), "student-conflict");
  command("a1", "admin-update-user", { userId: "c1", changes: { role: "coach" } });
  assert.equal(store.findUserById("c1").coachId, "coach1", "Re-promotion reuses the same coach identity");
}

// Login throttling is per (IP, account) plus a higher global cap.
{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "server-hardening-"));
  const store = openProductStore({ databasePath: path.join(temp, "auth.sqlite") });
  try {
    const password = "correct-horse-battery";
    store.createUser({ email: "victim@test.local", name: "Victim", role: "student", passwordHash: await hashPassword(password) });
    const auth = createAuthService({ store, rateLimits: { loginAccount: 3, loginAccountGlobal: 6, loginIp: 100 } });
    const login = (ip, pw) => auth.login({ headers: {}, socket: { remoteAddress: ip } }, { setHeader() {} }, { email: "victim@test.local", password: pw }, {}, false).then(() => 200, e => e.status);
    for (let i = 0; i < 3; i++) assert.equal(await login("10.0.0.9", "wrong-password-1"), 401);
    assert.equal(await login("10.0.0.9", password), 429, "The guessing IP is throttled");
    assert.equal(await login("10.0.0.1", password), 200, "Another IP's real user is not locked out");
    for (let i = 0; i < 3; i++) await login(`10.0.1.${i}`, "wrong-password-1");
    assert.equal(await login("10.0.0.2", password), 429, "Distributed guessing still reaches the global cap");
  } finally { store.close(); fs.rmSync(temp, { recursive: true, force: true }); }
}

// Spellings a case-insensitive or Unicode-folding file system maps onto a
// protected directory: case, long s (U+017F), fullwidth full stop.
const privateUrls = ["/scripts/product-db.mjs", "/Scripts/product-admin.mjs", "/tests/server-hardening.mjs", "/TESTS/product-domain-support/fixture.mjs", "/docs/", "/artifacts/", "/Server/dev-server.mjs", "/SERVER/product/http.mjs", "/%C5%BFerver/dev-server.mjs", "/%C5%BFERVER/static-protection.mjs", "/Node_Modules/esbuild/package.json", "/%EF%BC%8Egit/HEAD", "/%EF%BC%8Etmp/x.js"];
{
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "server-hardening-identity-")));
  try {
    for (const dir of ["server", "admin/login", "public", ".hidden"]) fs.mkdirSync(path.join(temp, dir), { recursive: true });
    for (const file of ["server/a.mjs", "admin/index.html", "admin/login/index.html", "public/a.js", ".hidden/a.js"]) fs.writeFileSync(path.join(temp, file), "");
    const check = file => classifyStaticFile(temp, path.join(temp, file));
    assert.deepEqual(await check("server/a.mjs"), { hidden: true, adminPage: false });
    assert.deepEqual(await check(".hidden/a.js"), { hidden: true, adminPage: false });
    assert.deepEqual(await check("admin/index.html"), { hidden: false, adminPage: true });
    assert.deepEqual(await check("admin/login/index.html"), { hidden: false, adminPage: false });
    assert.deepEqual(await check("public/a.js"), { hidden: false, adminPage: false });
    for (const part of ["Server", "ſerver", "SERVER", "node_MODULES", "．git", ".git"]) assert.equal(isPrivateSegment(part), true, part);
    assert.equal(isPrivateSegment("student"), false);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
{
  const dev = createDevServer({ mapsApiKey: "" });
  await new Promise(resolve => dev.listen(0, "127.0.0.1", resolve));
  const devBase = `http://127.0.0.1:${dev.address().port}`;
  try {
    for (const url of privateUrls) assert.equal((await fetch(devBase + url)).status, 404, `dev ${url}`);
    assert.equal((await fetch(devBase + "/student/index.html")).status, 200);
    for (const url of ["/%00", "/student/index.html%00.js"]) assert.equal((await fetch(devBase + url)).status, 400, `dev ${url}`);
  } finally { await new Promise(resolve => dev.close(resolve)); }
}

// HTTP: case-insensitive private paths, malformed encoding, frame headers.
{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "server-hardening-http-"));
  const server = createProductServer({ databasePath: path.join(temp, "p.sqlite"), businessHandler: createProductApi() });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Case variants exist only on case-insensitive file systems (macOS default);
    // elsewhere they are simply missing, which is equally safe.
    const caseInsensitive = fs.existsSync("ADMIN");
    for (const url of ["/admin/index.html", "/Admin/index.html", "/ADMIN/", "/aDmIn/index.html"]) assert.equal((await fetch(base + url)).status, url === "/admin/index.html" || caseInsensitive ? 401 : 404, url);
    for (const url of privateUrls) assert.equal((await fetch(base + url)).status, 404, url);
    assert.equal((await fetch(base + "/%E0%A4%A")).status, 400);
    for (const url of ["/%00", "/student/index.html%00.js", "/js/%00/x.js"]) assert.equal((await fetch(base + url)).status, 400, url);
    // Every real site asset stays reachable: role pages, js/, css/, assets/.
    const siteFiles = ["index.html", ...["js", "css", "assets", "coach", "student", "admin/login"].flatMap(dir => fs.readdirSync(dir, { recursive: true }).map(file => path.join(dir, file)))]
      .filter(file => fs.statSync(file).isFile() && /\.(html|m?js|css|svg|png|jpe?g|webp|woff2|ico)$/.test(file));
    assert(siteFiles.length > 100, "site asset inventory");
    for (const file of siteFiles) assert.equal((await fetch(`${base}/${file.split(path.sep).map(encodeURIComponent).join("/")}`)).status, 200, file);
    const coach = await fetch(base + "/api/coaches/%E0/public");
    assert.equal(coach.status, 400); assert.equal((await coach.json()).code, "invalid-url");
    const page = await fetch(base + "/login/index.html");
    assert.equal(page.headers.get("x-frame-options"), "DENY");
    assert.equal(page.headers.get("content-security-policy"), "frame-ancestors 'none'");
  } finally { await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); }
}

// Client: a student command rebases once after someone else's unrelated write.
{
  let revision = 4; const sent = [];
  const client = {
    readContext: () => ({ mode: "service" }),
    readSession: () => ({ user: { id: "s1", status: "active" } }),
    readBootstrap: () => ({ revision, sequence: revision, data: {} }),
    getBootstrap: async () => { revision = 5; return { ok: true }; },
    createCommand: (type, payload, { expectedRevision }) => ({ id: `id-${sent.length}`, type, payload, expectedRevision }),
    executeCommand: async command => { sent.push(command); return command.expectedRevision === 5 ? { ok: true, status: 200, data: { revision: 6 } } : { ok: false, status: 409, code: "revision-conflict", message: "stale" }; },
  };
  const owner = { readServiceOwnerState: () => ({ service: true, actorId: "s1", revision }), receiveServiceProjection: () => ({ ok: true }) };
  const operations = createServiceOperations({ client, loadOwner: async () => owner });
  await operations.initializeServiceOperations();
  const receipt = await operations.executeServiceCommand("book", { slotId: "open1" });
  assert.equal(receipt.ok, true); assert.deepEqual(sent.map(row => row.expectedRevision), [4, 5]);
  assert.notEqual(sent[0].id, sent[1].id, "The rebased command is a new operation");
  revision = 4; sent.length = 0;
  const strict = await operations.executeServiceCommand("save-student-profile", { profileVersion: 0, patch: {} });
  assert.equal(strict.code, "revision-conflict"); assert.equal(sent.length, 1, "Draft-versioned commands are not rebased");
}

assert.equal(formatCancellationLead(1440), "24 小时");
assert.equal(formatCancellationLead(2880), "2 天");
assert.equal(formatCancellationLead(90), "1 小时 30 分钟");
assert.equal(formatCancellationLead(30), "30 分钟");
assert.equal(formatCancellationLead(0), "0 分钟");

console.log("Server hardening PASS: start grid, bounded exact receipt replay, open request limit, field types, per-IP login throttle, case/Unicode-equivalent private paths by on-disk identity, bad encoding/NUL 400, non-site dirs hidden with all site assets served, frame headers, client rebase and cancellation lead label.");
