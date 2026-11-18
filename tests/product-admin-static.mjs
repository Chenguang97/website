import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
const code = buildSync({ stdin: { contents: `import {ready} from './js/admin-entry.js'; window.adminStaticReady=ready.then(async()=>{window.adminStaticApp=await import('./js/admin/app.js');});`, resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", platform: "browser" }).outputFiles[0].text;
const errors = [], console = new VirtualConsole(); console.on("jsdomError", error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync("admin/index.html", "utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ""), { url: "https://static.test/admin/", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: console });
const storage = {}, writes = [], downloads = [], revoked = []; let unavailable = false, requests = 0;
Object.defineProperty(dom.window, "localStorage", { value: {
  getItem(key) { return storage[key] ?? null; },
  setItem(key, value) { writes.push(key); if (unavailable) throw new dom.window.DOMException("quota fixture", "QuotaExceededError"); storage[key] = value; },
  removeItem(key) { delete storage[key]; },
} });
dom.window.TextEncoder = TextEncoder;
dom.window.URL.createObjectURL = blob => { downloads.push(blob); return "blob:owned-backup"; };
dom.window.URL.revokeObjectURL = url => revoked.push(url);
dom.window.HTMLAnchorElement.prototype.click = function () { assert.equal(this.download.endsWith(".json"),true); };
dom.window.HTMLDialogElement.prototype.showModal = function(){this.open=true;};
dom.window.HTMLDialogElement.prototype.close = function(){this.open=false;};
dom.window.fetch = async () => { requests++; return { status: 404, ok: false, headers: { get: name => name.toLowerCase() === "content-type" ? "application/json" : null }, text: async () => '{"error":"接口不存在。"}' }; };
dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
try {
  dom.window.eval(code); await dom.window.adminStaticReady;
  const { document, adminStaticApp: app } = dom.window;
  assert.equal(document.getElementById("adminProduct").hidden, true);
  assert.equal(document.getElementById("resetDemo").hidden, false);
  assert.equal(document.getElementById("adminCoachCount").textContent, "3");
  const beforeRequests = requests;
  const first = app.initializeAdminApp(); assert.equal(app.initializeAdminApp(), first);
  const beforeExport = writes.length;
  document.getElementById("adminExportLocal").click();
  assert.equal(downloads.length,1); assert.equal(writes.length,beforeExport,"Explicit backup download never writes or removes data");
  const exported = await new Promise((resolve,reject) => {const reader=new dom.window.FileReader();reader.onload=()=>resolve(JSON.parse(reader.result));reader.onerror=reject;reader.readAsText(downloads[0]);});
  assert.equal(exported.format,"icecoach-local-backup"); assert.equal(exported.source.version,2);
  assert(exported.privateTrace.rawByKey); assert(document.getElementById("adminExportStatus").textContent.includes("开始下载"));
  const beforeCancel = writes.length;
  document.getElementById("resetDemo").click(); assert.equal(document.getElementById("adminResetDialog").open,true);
  document.getElementById("adminResetCancel").click(); assert.equal(writes.length,beforeCancel);
  document.getElementById("adminResetConfirm").click(); assert.equal(writes.length,beforeCancel,"Closed confirmation cannot reset");
  document.getElementById("resetDemo").click(); document.getElementById("adminResetConfirm").click();
  assert(document.getElementById("adminResetReceipt").textContent.includes("已恢复本地示例并保存"));
  assert(writes.some(key => key.includes("profiles")) && writes.some(key => key.includes("slots")));
  document.getElementById("resetDemo").click();
  const beforeEscape = writes.length;
  document.getElementById("adminResetDialog").dispatchEvent(new dom.window.Event("cancel",{cancelable:true}));
  assert.equal(writes.length,beforeEscape); assert.equal(document.getElementById("adminResetDialog").open,false);
  assert.equal(document.activeElement,document.getElementById("resetDemo"));
  first.destroy(); assert.deepEqual(revoked,["blob:owned-backup"]);
  const second = app.initializeAdminApp(); assert.notEqual(second, first);
  unavailable = true; document.getElementById("resetDemo").click(); document.getElementById("adminResetConfirm").click();
  assert(document.getElementById("adminResetReceipt").textContent.includes("部分内容未能保存"));
  assert.equal(requests, beforeRequests, "Local reset must not call account-service mutations");
  second.destroy(); assert.deepEqual(errors, []);
  process.stdout.write("Admin static PASS: explicit demo/source gate, real local counts, idempotent lifecycle, reset resource/partial-failure receipt and no remote reset.\n");
} finally { dom.window.close(); }
