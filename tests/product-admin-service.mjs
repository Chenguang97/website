import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { buildSync } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import { createProductServer } from "../server/product/http.mjs";
import { createProductApi } from "../server/product/product-api.mjs";
import { seedProductDatabase, syntheticPassword } from "../scripts/product-db.mjs";
import { exportSavedLocalApplicationData } from "../js/core/data-store.js";
import { connectServiceSource, slotsStorageKey, profileStorageKey, blockedStorageKey, bookingRequestsStorageKey } from "../js/core/config.js";
import { serializeSlots } from "../js/domain/schedule-codec.mjs";

// Actual C client/owner + A HTTP listener/auth + B business + SQLite, no socket/browser.
// Run on the coordinated source after C integration (or a recorded no.git composition).
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "product-admin-service-"));
const databasePath = path.join(temp, "test.sqlite");
const now = new Date("2035-01-01T12:00:00-07:00");
let server, dom;
const requests = [];
let failAfterCommit = null;
function dispatch(route, options = {}, jar = { cookie: "" }) {
  return new Promise((resolve, reject) => {
    const url = new URL(route, "http://127.0.0.1:4174");
    const method = options.method || "GET";
    const req = Readable.from(options.body ? [options.body] : []);
    const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([key,value]) => [key.toLowerCase(), value]));
    Object.assign(req, { method, url: url.pathname + url.search, headers: { host: "127.0.0.1:4174", ...(jar.cookie ? { cookie: jar.cookie } : {}), ...(!["GET","HEAD"].includes(method) ? { origin: url.origin } : {}), ...headers }, socket: { localPort: 4174, remoteAddress: "127.0.0.1" } });
    const responseHeaders = {};
    const res = {
      headersSent: false,
      setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [name,value] of Object.entries(values)) this.setHeader(name,value); return this; },
      end(value = "") {
        let text = value.toString(), transportStatus = this.status;
        const command = options.body ? JSON.parse(options.body) : null;
        if (url.pathname === "/api/commands" && this.status === 200 && command?.type === failAfterCommit) {
          failAfterCommit = null; transportStatus = 502;
          text = JSON.stringify({ ok: false, code: "proxy-error", message: "Response lost after commit" });
        }
        if (responseHeaders["set-cookie"]) jar.cookie = responseHeaders["set-cookie"].split(";")[0];
        requests.push({ method, path: url.pathname, body: options.body ? JSON.parse(options.body) : null, status: this.status, transportStatus });
        resolve({ ok: transportStatus >= 200 && transportStatus < 300, status: transportStatus, headers: { get: name => responseHeaders[name.toLowerCase()] || null }, text: async () => text, json: async () => JSON.parse(text) });
      },
    };
    req.once("error", reject); server.emit("request", req, res);
  });
}
async function wait(predicate, label) {
  for (let attempt = 0; attempt < 200; attempt++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error(`Timed out: ${label}`);
}
try {
  await seedProductDatabase({ databasePath, now });
  server = createProductServer({ databasePath, clock: () => new Date(now), businessHandler: createProductApi() });
  const store = server.productStore;
  const original = store.readWorkspace();
  const student = store.listUsers().find(user => user.role === "student");
  const paid = original.data.slots.find(row => row.coachId === "local-coach");
  Object.assign(paid, { booked: true, studentUserId: student.id, student: { name: student.name, email: student.email, unknown: "keep" }, lessonPrice: 73 });
  original.data.coachProfiles["local-coach"].future = { keep: [1] };
  original.data.coachProfiles["local-coach"].lessonOptions[0].future = { keep: 2 };
  store.transaction(() => store.writeWorkspace({ expectedRevision: original.revision, data: original.data }));
  const anonymousJar = { cookie: "" };
  const registration = await dispatch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Pending Coach", email: "pending@example.test", password: "PendingCoach2026!", role: "coach" }) }, anonymousJar);
  assert.equal(registration.status, 200);
  const pending = (await registration.json()).user;
  const jar = { cookie: "" };
  const loggedIn = await dispatch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@icecoach.test", password: syntheticPassword }) }, jar);
  assert.equal(loggedIn.status, 200);
  const script = buildSync({ stdin: { contents: `import {ready} from './js/admin-entry.js'; window.testAdminReady=ready.then(async () => { const {readConfirmedServiceProjection,readServiceOwnerState}=await import('./js/core/state.js'); window.testAdminOwner={readConfirmedServiceProjection,readServiceOwnerState}; window.testAdminReset=(await import('./js/admin/actions.js')).resetDemoData; });`, resolveDir: process.cwd() }, bundle: true, write: false, platform: "browser", format: "iife" }).outputFiles[0].text;
  const errors = [], console = new VirtualConsole(); console.on("jsdomError", error => errors.push(error.message));
  dom = new JSDOM(fs.readFileSync("admin/index.html", "utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ""), { url: "http://127.0.0.1:4174/admin/", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: console });
  const businessReads=[];
  const originalGet=dom.window.Storage.prototype.getItem;
  dom.window.Storage.prototype.getItem=function(key){businessReads.push(key);return originalGet.call(this,key);};
  dom.window.fetch = (url, options) => dispatch(url, options, jar);
  dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  dom.window.eval(script); await dom.window.testAdminReady;
  const doc = dom.window.document;
  assert.equal(doc.getElementById("adminProduct").hidden, false);
  assert.equal(doc.getElementById("resetDemo").hidden, true);
  assert.equal(doc.getElementById("adminExportLocal").closest("#adminLocalNotice").hidden,true);
  assert(!businessReads.some(key=>[slotsStorageKey,profileStorageKey,blockedStorageKey,bookingRequestsStorageKey].includes(key)),"Service mount cannot read old business storage");
  const beforeForbiddenReset = store.readWorkspace();
  assert.equal(dom.window.testAdminReset().ok, false);
  assert.deepEqual(store.readWorkspace(), beforeForbiddenReset);
  assert.equal(doc.getElementById("adminCoachCount").textContent, "3");
  assert.equal(doc.getElementById("adminBookedCount").textContent, "1");
  const form = key => doc.querySelector(`[data-admin-form="${key}"]`);
  function edit(key, name, value, type = "input") {
    const field = form(key).elements.namedItem(name); if (field.type === "checkbox") field.checked = value; else field.value = value;
    field.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
  }
  async function submit(key) {
    form(key).dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await wait(() => form(key).getAttribute("aria-busy") === "false", key);
    return form(key).querySelector("[data-feedback]").textContent;
  }
  edit("user", "userId", pending.id, "change"); edit("user", "status", "active", "change");
  assert((await submit("user")).includes("已保存")); assert.equal(store.findUserById(pending.id).status, "active");
  edit("permission", "coachId", pending.coachId, "change");
  assert((await submit("permission")).includes("已保存"));
  assert(store.readWorkspace().data.rinkPermissions.some(row => row.coachId === pending.coachId && row.status === "approved"));
  const paidBeforeGrantChange = JSON.parse(JSON.stringify(store.readWorkspace().data.slots.find(row => row.id === paid.id)));
  const otherGrant = JSON.parse(JSON.stringify(store.readWorkspace().data.rinkPermissions.find(row => row.coachId === "other-coach")));
  edit("permission", "coachId", "local-coach", "change");
  for (const status of ["suspended", "removed"]) {
    edit("permission", "status", status, "change"); assert((await submit("permission")).includes("已保存"));
    assert.deepEqual(store.readWorkspace().data.slots.find(row => row.id === paid.id), paidBeforeGrantChange);
    assert.deepEqual(store.readWorkspace().data.rinkPermissions.find(row => row.coachId === "other-coach"), otherGrant);
  }
  edit("profile", "coachId", pending.coachId, "change");
  const served = [...form("profile").querySelectorAll('[data-field="served"]')].find(field => field.value === "Local Test Rink");
  served.checked = true; served.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  edit("profile", "rate", "60");
  form("profile").querySelector("[data-add-lesson]").click();
  const courseRow = form("profile").querySelector('[data-list-row="lesson"]');
  for (const [name,value] of [["name","30 minute"],["duration","30"],["price","60"]]) {
    const field = courseRow.querySelector(`[data-field="${name}"]`); field.value = value; field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  }
  edit("profile", "photoUrl", "/assets/coaches/maya-chen.jpg");
  assert((await submit("profile")).includes("已保存")); assert.equal(store.readWorkspace().data.coachProfiles[pending.coachId].name, "Pending Coach");
  edit("profile", "coachId", "local-coach", "change");
  const priceControl = form("profile").querySelector('[data-list-row="lesson"] [data-field="price"]');
  priceControl.value = "90"; priceControl.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  edit("profile", "city", "Phoenix updated");
  failAfterCommit = "admin-save-coach-profile";
  form("profile").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  edit("profile", "city", "Typed after submit");
  await wait(() => form("profile").getAttribute("aria-busy") === "false", "uncertain profile save");
  assert(form("profile").querySelector("[data-feedback]").textContent.includes("结果未知"));
  assert.equal(store.readWorkspace().data.coachProfiles["local-coach"].city, "Phoenix updated");
  const revisionAfterCommit = store.readWorkspace().revision;
  const firstSave = requests.filter(request => request.body?.type === "admin-save-coach-profile").at(-1);
  form("profile").querySelector("[data-retry]").click();
  await wait(() => form("profile").getAttribute("aria-busy") === "false", "same id retry");
  const retrySave = requests.filter(request => request.body?.type === "admin-save-coach-profile").at(-1);
  assert.deepEqual(retrySave.body, firstSave.body);
  assert.equal(store.readWorkspace().revision, revisionAfterCommit, "Retry after actual commit must not duplicate DB mutation");
  assert.equal(form("profile").elements.city.value, "Typed after submit", "Actual shared owner ack must retain subsequent admin input");
  const profileReceipt = form("profile").querySelector("[data-feedback]").textContent; assert(profileReceipt.includes("已保存"), profileReceipt);
  assert.equal(store.readWorkspace().data.coachProfiles["local-coach"].lessonOptions[0].price, 90);
  assert.deepEqual(store.readWorkspace().data.coachProfiles["local-coach"].future, { keep: [1] });
  assert.equal(store.readWorkspace().data.slots.find(row => row.id === paid.id).lessonPrice, 73);
  // Self-demotion/status guard comes from the actual server, not optimistic client state.
  edit("user", "userId", store.listUsers().find(user => user.role === "admin").id, "change"); edit("user", "status", "suspended", "change");
  const self = await submit("user"); assert(self.includes("不能撤销"), self);
  assert.equal(store.listUsers().find(user => user.role === "admin").status, "active");
  edit("rink", "id", "local-rink", "change"); edit("rink", "name", "Cannot rename booked venue");
  const protectedRink = await submit("rink"); assert(protectedRink.includes("已有预约"), protectedRink);
  edit("rink", "name", "Local Test Rink"); edit("rink", "address", "Updated address");
  form("rink").querySelector("[data-add-closure]").click();
  const closure = form("rink").querySelector('[data-list-row="closure"]');
  for (const [name,value] of [["date","2035-01-05"],["start","09:00"],["end","10:00"]]) {
    const field = closure.querySelector(`[data-field="${name}"]`); field.value = value; field.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
  }
  closure.querySelector('[data-field="dayEnd"]').checked = true;
  closure.querySelector('[data-field="dayEnd"]').dispatchEvent(new dom.window.Event("change",{bubbles:true}));
  assert((await submit("rink")).includes("已保存"));
  assert.equal(store.readWorkspace().data.rinks[0].address, "Updated address");
  for (const [name,value] of [["sessionRinkId","local-rink"],["sessionDate","2035-01-03"],["sessionStart","14:00"],["sessionEnd","15:00"],["sessionName","Dated session"],["sessionCapacity","10"],["sessionPrice","0"]]) edit("sessions",name,value);

  assert((await submit("sessions")).includes("已保存")); assert(store.readWorkspace().data.freestyleSessions.some(row => row.name === "Dated session"));
  // A real readonly exporter packet goes through the ordinary file chooser and B import.
  const exportedSlots=[{ id: "legacy-unclaimed", coachId: "legacy-coach", date: "2035-01-15", start: "13:00", end: "13:30", location: "Local Test Rink", booked: true, lessonPrice: 42, student: { name: "Unclaimed", email: student.email, photoUrl:"data:image/png;base64,private" }, future: { keep: 3 } },
    { id: "legacy-explicit-student", coachId: "legacy-coach", date: "2035-01-16", start: "13:00", end: "13:30", location: "Local Test Rink", booked: true, lessonPrice: 45, student:{name:"Mapped explicitly",email:"different@example.test"}, future:{keep:4} }];
  const localRaw={ [slotsStorageKey]:serializeSlots(exportedSlots,{futureEnvelope:{keep:1}}),[profileStorageKey]:"{}",[blockedStorageKey]:"[]",[bookingRequestsStorageKey]:"[]" };
  connectServiceSource({readContext:()=>({mode:"demo",service:false}),readSession:()=>null,readBootstrap:()=>null,readPublicCoachProfiles:()=>[]});
  globalThis.localStorage={getItem:key=>localRaw[key]??null,setItem(){assert.fail("Export cannot write");},removeItem(){assert.fail("Export cannot remove");}};
  const backup=exportSavedLocalApplicationData(); delete globalThis.localStorage;
  assert.equal(backup.ok,true); assert.equal(backup.readyForImport,true);
  const fileInput=doc.getElementById("adminLegacyFile");
  Object.defineProperty(fileInput,"files",{configurable:true,value:[new dom.window.File([backup.text],"local-backup.json",{type:"application/json"})]});
  fileInput.dispatchEvent(new dom.window.Event("change",{bubbles:true}));
  await wait(()=>form("legacy").querySelector('[data-mapping="coachMapping"]'),"exported backup file read");
  const teacherMapping = form("legacy").querySelector('[data-mapping="coachMapping"]');
  teacherMapping.value = "local-coach"; teacherMapping.dispatchEvent(new dom.window.Event("change",{bubbles:true}));
  assert.equal(form("legacy").querySelector('[data-mapping="studentMapping"]').value, "", "No email-based automatic student mapping");
  const explicitStudent=form("legacy").querySelector('[data-mapping="studentMapping"][data-source-key="legacy-explicit-student"]');
  explicitStudent.value=student.id;explicitStudent.dispatchEvent(new dom.window.Event("change",{bubbles:true}));
  const revisionBeforeDryRun = store.readWorkspace().revision;
  assert((await submit("legacy")).includes("检查通过")); assert.equal(store.readWorkspace().revision, revisionBeforeDryRun);
  doc.getElementById("adminImportConfirm").checked = true; doc.getElementById("adminImportConfirm").dispatchEvent(new dom.window.Event("change"));
  assert.equal(doc.getElementById("adminApplyImport").disabled, false); doc.getElementById("adminApplyImport").click();
  await wait(() => form("legacy").getAttribute("aria-busy") === "false", "actual import");
  const imported = store.readWorkspace().data.slots.find(row => row.id === "legacy-unclaimed");
  assert(imported); assert.equal(imported.student.photoUrl,"data:image/png;base64,private");
  const linked=store.readWorkspace().data.slots.find(row=>row.id==="legacy-explicit-student");
  assert.equal(linked.studentUserId,student.id); assert.deepEqual(linked.future,{keep:4});
  assert.equal(imported.studentUserId, null); assert.equal(imported.ownershipStatus, "unclaimed"); assert.deepEqual(imported.future, { keep: 3 });
  assert.equal(store.readWorkspace().data.slots.find(row => row.id === paid.id).lessonPrice, 73);
  assert((await submit("legacy")).includes("检查发现")); assert.equal(doc.getElementById("adminApplyImport").disabled, true);
  assert.equal(store.readWorkspace().data.slots.filter(row => row.id === imported.id).length, 1);
  assert.equal(dom.window.testAdminOwner.readConfirmedServiceProjection().revision, store.readWorkspace().revision);
  assert(!doc.body.textContent.includes("passwordHash") && !doc.body.textContent.includes("scrypt$"));
  const adminId = store.listUsers().find(user => user.role === "admin").id;
  store.updateUser(adminId, { status: "suspended" }); doc.getElementById("adminRefresh").click();
  await wait(() => !doc.getElementById("adminIdentityRecovery").hidden, "session expiry quarantine");
  assert.equal(doc.getElementById("adminUserList").textContent, "");
  assert.equal(form("user").querySelector('[type="submit"]').disabled, true);
  assert.deepEqual(errors, []);
  process.stdout.write("Admin service PASS (NO TCP): actual C entry/client/immutable owner + A auth/listener + B handlers/SQLite; approval, per-rink grants, protected profile snapshots, rink/session writes, explicit dryRun/unclaimed append-only import and revoked-scope quarantine.\n");
} finally { dom?.window.close(); server?.closeProductStore(); fs.rmSync(temp, { recursive: true, force: true }); }
