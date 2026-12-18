import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
const copy = value => JSON.parse(JSON.stringify(value));
const freeze = value => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const fixture = () => ({ users: [
  { id: "admin", name: "Admin", email: "admin@test", role: "admin", status: "active" },
  { id: "coach-user", coachId: "coach", name: "Coach <img src=x onerror=alert(1)>", email: "coach@test", role: "coach", status: "pending" },
  { id: "student", name: "Student", email: "student@test", role: "student", status: "active" },
], coachProfiles: { coach: { coachId: "coach", name: "Coach", rate: 60, basePriceUnitMinutes: 30, homeRink: "Rink", servedRinks: ["Rink"], lessonOptions: [{ id: "l30", name: "Private", duration: 30, price: 60, future: { keep: 1 } }], future: { retained: [1] } } },
  rinks: [{ id: "rink", name: "Rink", address: "Address", active: true, closures: [] }],
  rinkPermissions: [], freestyleSessions: [], slots: [
    { id: "paid", coachId: "coach", date: "2035-01-08", start: "09:00", end: "09:30", location: "Rink", booked: true, student: { name: "Student", email: "student@test" }, lessonPrice: 73 },
    { id: "cancelled", coachId: "coach", date: "2035-01-09", start: "09:00", end: "09:30", booked: true, status: "Cancelled", lessonPrice: 60 },
  ], blockedExceptions: [{ id: "rest", coachId: "coach", date: "2035-01-09", start: "11:00", end: "12:00", note: "Rest" }], scheduling: { blocks: [] }, bookingRequests: [] });
let createAdminProductController;
async function setup() {
  const dom = new JSDOM(fs.readFileSync("admin/index.html", "utf8"), { url: "https://test.local/admin/", pretendToBeVisual: true });
  // React DOM resolves focus and input state in the active browser realm.
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  ({ createAdminProductController } = await import("../js/admin/product-controller.js"));
  let facts = freeze({ actorId: "admin", revision: 1, sequence: 1, data: fixture() });
  let identity = { actorId: "admin", role: "admin", identityCurrent: true };
  const calls = []; let next = null, serial = 0;
  const port = {
    readProjection: () => facts, readIdentity: () => identity,
    execute(type, payload) { const operation = freeze({ actorId: identity.actorId, command: { id: `op-${++serial}`, type, payload: copy(payload), expectedRevision: facts.revision } }); calls.push(operation); return next ? next(operation) : Promise.resolve({ ok: false, committed: false, code: "rejected", message: "Rejected", status: 403, operation }); },
    saveProfile: payload => port.execute("admin-save-coach-profile", payload),
    retry(receipt) { calls.push(receipt.operation); return next(receipt.operation); },
    refresh: async () => ({ ok: true, applied: true }), reload() { calls.push("reload"); },
  };
  const root = dom.window.document.querySelector("main");
  const controller = createAdminProductController({ root, port });
  const form = key => root.querySelector(`[data-admin-form="${key}"]`);
  const edit = (key, name, value, type = "input") => { const node = form(key).elements.namedItem(name); if (node.type === "checkbox") node.checked = value; else node.value = value; node.dispatchEvent(new dom.window.Event(type, { bubbles: true })); };
  const submit = key => form(key).dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  return { dom, root, controller, form, edit, submit, calls, port,
    next: callback => { next = callback; }, identity: nextIdentity => { identity = nextIdentity; },
    facts: () => facts, update: callback => { const data = copy(facts.data); callback(data); facts = freeze({ actorId: identity.actorId, revision: facts.revision + 1, sequence: facts.sequence + 1, data }); },
    success(operation, result = {}, extra = {}) { return { ok: true, applied: true, committed: true, status: 200, data: { revision: facts.revision, result }, operation, ...extra }; },
    cleanup() { controller.destroy(); dom.window.close(); delete globalThis.window; delete globalThis.document; },
  };
}
{
  const ui = await setup();
  try {
    assert.equal(ui.root.querySelector("#resetDemo").hidden, true);
    assert.equal(ui.root.querySelector("#adminBookedCount").textContent, "1");
    assert(ui.root.querySelector("#adminRecordList").textContent.includes("取消记录"));
    assert(ui.root.querySelector("#adminRecordList").textContent.includes("不可预约"));
    assert.equal(ui.root.querySelectorAll("img").length, 0, "External names render as text");
    ui.edit("user", "userId", "coach-user", "change");
    assert.equal(ui.form("user").elements.status.value, "pending");
    ui.edit("user", "status", "active", "change");
    ui.submit("user"); await tick();
    assert.equal(ui.calls[0].command.type, "admin-update-user");
    assert.deepEqual(ui.calls[0].command.payload, { userId: "coach-user", changes: { name: "Coach <img src=x onerror=alert(1)>", role: "coach", status: "active" } });
    assert(ui.form("user").querySelector("[data-feedback]").textContent.includes("Rejected"));
    assert.equal(ui.form("user").elements.status.value, "active", "Rejection retains draft");
    assert.equal(ui.form("user").getAttribute("aria-busy"), "false");
    ui.edit("permission", "status", "suspended", "change"); ui.submit("permission"); await tick();
    assert.deepEqual(ui.calls.at(-1).command.payload, { coachId: "coach", rinkId: "rink", status: "suspended" });
    assert.equal(ui.facts().data.slots[0].lessonPrice, 73);
    const userFilter = ui.root.querySelector("#adminUserFilter"); userFilter.value = "pending"; userFilter.dispatchEvent(new ui.dom.window.Event("input"));
    assert.equal(ui.root.querySelectorAll("#adminUserList tbody tr").length, 1);
  } finally { ui.cleanup(); }
}
{
  const ui = await setup(); let resolve;
  try {
    ui.edit("rink", "name", "Unrelated unsaved rink");
    ui.edit("profile", "name", "Submitted");
    ui.next(operation => new Promise(done => { resolve = () => { ui.update(data => { data.coachProfiles.coach = operation.command.payload.profile; }); done(ui.success(operation)); }; }));
    ui.submit("profile");
    assert.equal(ui.form("profile").getAttribute("aria-busy"), "true");
    ui.edit("profile", "name", "Typed while awaiting"); resolve(); await tick();
    assert.equal(ui.form("profile").elements.name.value, "Typed while awaiting");
    assert.equal(ui.form("rink").elements.name.value, "Unrelated unsaved rink");
    assert.deepEqual(ui.calls[0].command.payload.profile.future, { retained: [1] });
    assert.deepEqual(ui.calls[0].command.payload.profile.lessonOptions[0].future, { keep: 1 });
    assert.equal(ui.calls[0].command.payload.profile.name, "Submitted");
    assert.equal(ui.form("profile").querySelector('[type="submit"]').disabled, false);
  } finally { ui.cleanup(); }
}
{
  const ui = await setup();
  try {
    ui.edit("profile", "name", "Keep draft");
    ui.next(operation => Promise.resolve({ ok: false, status: 502, committed: "unknown", code: "network", retryable: true, message: "Disconnected", operation }));
    ui.submit("profile"); await tick();
    const original = ui.calls[0];
    assert.equal(ui.form("profile").querySelector('[type="submit"]').disabled, true);
    ui.edit("profile", "name", "Later draft");
    await ui.controller.refresh();
    assert.equal(ui.form("profile").querySelector('[type="submit"]').disabled, true, "Refresh does not disprove an unknown commit");
    ui.next(operation => { ui.update(data => { data.coachProfiles.coach = operation.command.payload.profile; }); return Promise.resolve(ui.success(operation)); });
    ui.form("profile").querySelector("[data-retry]").click(); await tick();
    assert.equal(ui.calls[1], original, "Explicit retry must reuse the opaque operation and key");
    assert.equal(ui.form("profile").elements.name.value, "Later draft");
    assert.equal(ui.calls[1].command.payload.profile.name, "Keep draft");
  } finally { ui.cleanup(); }
}
{
  const ui = await setup();
  try {
    ui.edit("profile", "name", "My edit");
    ui.next(operation => Promise.resolve({ ok: false, status: 409, committed: false, code: "revision-conflict", message: "Refresh", operation }));
    ui.submit("profile"); await tick();
    assert.equal(ui.form("profile").querySelector("[data-rebase]").disabled, true);
    ui.update(data => { data.coachProfiles.coach.city = "New city"; });
    await ui.controller.refresh();
    ui.form("profile").querySelector("[data-rebase]").click();
    assert.equal(ui.form("profile").elements.name.value, "My edit");
    assert.equal(ui.form("profile").elements.city.value, "New city");
    ui.next(operation => Promise.resolve(ui.success(operation)));
    ui.submit("profile"); await tick();
    assert.equal(ui.calls.at(-1).command.payload.profile.city, "New city");
    assert.notEqual(ui.calls.at(-1).command.id, ui.calls[0].command.id);
  } finally { ui.cleanup(); }
}
{
  const ui = await setup();
  try {
    ui.edit("sessionBatch", "sessionsBatch", "not json"); ui.submit("sessionBatch"); await tick();
    assert.equal(ui.calls.length, 0); assert(ui.form("sessionBatch").querySelector("[data-feedback]").textContent.includes("JSON"));
    ui.edit("legacy", "source", '{"slots":[]}');
    ui.next(operation => Promise.resolve(ui.success(operation, { dryRun: true, valid: true, counts: { slots: 0 }, unclaimed: 0 })));
    ui.submit("legacy"); await tick();
    assert.equal(ui.calls[0].command.payload.dryRun, true);
    assert.equal(ui.root.querySelector("#adminApplyImport").disabled, true);
    const confirm = ui.root.querySelector("#adminImportConfirm"); confirm.checked = true; confirm.dispatchEvent(new ui.dom.window.Event("change"));
    assert.equal(ui.root.querySelector("#adminApplyImport").disabled, false);
    ui.next(operation => Promise.resolve(ui.success(operation, { dryRun: false, valid: true })));
    ui.root.querySelector("#adminApplyImport").click(); await tick();
    assert.equal(ui.calls.at(-1).command.payload.dryRun, false);
    ui.edit("legacy", "source", '{"slots":[],"x":1}');
    assert.equal(ui.root.querySelector("#adminApplyImport").disabled, true);
  } finally { ui.cleanup(); }
}
{
  const ui = await setup(); let resolve;
  try {
    ui.next(operation => new Promise(done => { resolve = () => done(ui.success(operation)); }));
    ui.submit("user"); ui.controller.destroy();
    const before = ui.root.innerHTML; resolve(); await tick();
    assert.equal(ui.root.innerHTML, before, "Destroy suppresses late DOM writes and finally effects");
  } finally { ui.cleanup(); }
}
{
  const ui = await setup(); let resolve;
  try {
    ui.next(operation => new Promise(done => { resolve = () => done(ui.success(operation)); }));
    ui.submit("user");
    ui.identity({ actorId: "other-admin", identityCurrent: true, role: "admin" });
    resolve(); await tick();
    assert.equal(ui.root.querySelector("#adminIdentityRecovery").hidden, false);
    assert(ui.form("user").hidden); assert.equal(ui.form("user").querySelector('[type="submit"]').disabled, true);
    assert.equal(ui.root.querySelector("#adminUserList").textContent, "");
    const count = ui.calls.length; ui.submit("permission"); await tick(); assert.equal(ui.calls.length, count);
  } finally { ui.cleanup(); }
}
{
  const ui = await setup();
  try {
    ui.next(operation => Promise.resolve(ui.success(operation, {}, { applied: false })));
    ui.submit("user"); await tick();
    assert(ui.form("user").querySelector("[data-feedback]").textContent.includes("已保存"));
    assert.equal(ui.form("user").querySelector('[type="submit"]').disabled, true);
    ui.port.refresh = async () => ({ ok: false, message: "offline", code: "network" });
    await ui.controller.refresh(); assert.equal(ui.form("user").querySelector('[type="submit"]').disabled, true);
    ui.port.refresh = async () => ({ ok: true, applied: true }); await ui.controller.refresh();
    assert.equal(ui.form("user").querySelector('[type="submit"]').disabled, false);
    ui.edit("profile", "name", "Protected draft");
    ui.edit("profile", "coachId", "coach", "change");
    assert.equal(ui.form("profile").elements.name.value, "Protected draft", "Explicit target selection must not silently discard a dirty form");
    ui.form("profile").querySelector("[data-discard]").click();
    assert.equal(ui.form("profile").elements.name.value, "Coach");
  } finally { ui.cleanup(); }
}

// Exercise ordinary row controls, not their hidden serialization fields.
{
  const ui = await setup(); let resolve;
  const change = (node, value, type = "input") => {
    if (node.type === "checkbox") node.checked = value; else node.value = value;
    node.dispatchEvent(new ui.dom.window.Event(type, { bubbles: true }));
  };
  try {
    const profile = ui.form("profile"), rows = () => [...profile.querySelectorAll('[data-list-row="lesson"]')];
    profile.querySelector("[data-add-lesson]").click();
    assert.equal(rows().length, 2);
    const added = rows()[1];
    for (const [field,value] of [["name","New course"],["duration","45"],["price","99"]]) change(added.querySelector(`[data-field="${field}"]`),value);
    const candidate = JSON.parse(profile.elements.lessonOptions.value), id = candidate[1].id;
    assert(id && id !== "l30"); assert.deepEqual(candidate[0].future,{keep:1});
    change(added.querySelector('[data-field="price"]'),"101");
    assert.equal(JSON.parse(profile.elements.lessonOptions.value)[1].id,id,"Editing a row never regenerates its stable identity");
    ui.next(operation => new Promise(done => { resolve = () => { ui.update(data => { data.coachProfiles.coach = operation.command.payload.profile; }); done(ui.success(operation)); }; }));
    ui.submit("profile");
    change(added.querySelector('[data-field="name"]'),"Typed after save");
    resolve(); await tick();
    assert.equal(rows()[1],added,"Acknowledgement does not remount edited course rows");
    assert.equal(added.querySelector('[data-field="name"]').value,"Typed after save");
    assert.equal(ui.calls[0].command.payload.profile.lessonOptions[1].name,"New course");
    rows()[0].querySelector("[data-remove-editor-row]").click();
    assert.equal(rows().length,1); assert.equal(JSON.parse(profile.elements.lessonOptions.value)[0].id,id);
    ui.next(operation => Promise.resolve({ok:false,committed:false,status:422,message:"Course still referenced",operation}));
    ui.submit("profile"); await tick();
    assert.equal(rows()[0].querySelector('[data-field="name"]').value,"Typed after save","Rejected course deletion must retain exact later input");
    // A refresh of another resource preserves both row DOM and draft values.
    ui.update(data => { data.rinks[0].address="Changed elsewhere"; }); await ui.controller.refresh();
    assert.equal(rows()[0],added);
    ui.form("profile").querySelector("[data-discard]").click();
    assert.deepEqual(JSON.parse(profile.elements.lessonOptions.value)[0].future,{keep:1});
    const rink=ui.form("rink"); rink.querySelector("[data-add-closure]").click();
    const closure=rink.querySelector('[data-list-row="closure"]');
    change(closure.querySelector('[data-field="date"]'),"2035-01-08");
    change(closure.querySelector('[data-field="start"]'),"22:07");
    change(closure.querySelector('[data-field="dayEnd"]'),true,"change");
    assert.equal(closure.querySelector('[data-field="end"]').disabled,true);
    assert.deepEqual(JSON.parse(rink.elements.closures.value),[{date:"2035-01-08",start:"22:07",end:"24:00"}]);
    closure.querySelector("[data-remove-editor-row]").click(); assert.deepEqual(JSON.parse(rink.elements.closures.value),[]);
  } finally { ui.cleanup(); }
}
{
  const ui=await setup();
  try {
    ui.update(data => { data.freestyleSessions.push({id:"existing-session",rinkId:"rink",date:"2035-01-08",start:"22:00",end:"24:00",name:"Evening",price:0,capacity:12,active:true}); });
    await ui.controller.refresh();
    ui.root.querySelector('[data-edit-resource="sessions"]').click();
    assert.equal(ui.form("sessions").elements.sessionId.value,"existing-session");
    assert.equal(ui.form("sessions").elements.sessionDayEnd.checked,true);
    assert.equal(ui.form("sessions").elements.sessionEnd.disabled,true);
    ui.edit("sessions","sessionName","Edited evening"); ui.submit("sessions"); await tick();
    assert.equal(ui.calls[0].command.payload.sessions[0].id,"existing-session");
    assert.equal(ui.calls[0].command.payload.sessions[0].end,"24:00");
    assert.equal(ui.calls[0].command.payload.sessions[0].name,"Edited evening");
    const stale=ui.controller; stale.destroy();
    const next=createAdminProductController({root:ui.root,port:ui.port});
    const before=ui.calls.length; ui.submit("user"); await tick();
    assert.equal(ui.calls.length,before+1,"Rebuilt controller must not duplicate old listeners");
    next.destroy();
  } finally { ui.cleanup(); }
}

{
  const ui=await setup(); let release;
  try {
    ui.update(data => { data.users.find(user => user.coachId === "coach").status="active"; });
    await ui.controller.refresh();
    const input=ui.root.querySelector("#adminLegacyFile");
    const pending={name:"pending.json",size:10,text:()=>new Promise(resolve=>{release=resolve;})};
    Object.defineProperty(input,"files",{configurable:true,value:[pending]});
    input.dispatchEvent(new ui.dom.window.Event("change",{bubbles:true}));
    assert.equal(ui.form("legacy").querySelector('[type="submit"]').disabled,true,"Reading a selected file blocks accidental check of the old source");
    ui.submit("legacy"); await tick(); assert.equal(ui.calls.length,0);
    assert.equal(ui.root.querySelector("#adminApplyImport").disabled,true);
    ui.edit("legacy","source",'{"slots":[],"newerPaste":true}');
    assert.equal(ui.form("legacy").querySelector('[type="submit"]').disabled,false);
    release('{"slots":[],"staleFile":true}'); await tick();
    assert.equal(JSON.parse(ui.form("legacy").elements.source.value).newerPaste,true,"Slow file read cannot overwrite a later paste");
    Object.defineProperty(input,"files",{configurable:true,value:[{name:"selected.json",size:20,text:async()=>JSON.stringify({slots:[{id:"private-booking",coachId:"old",booked:true,student:{name:"Private contact",email:"private@test"}}]})}]});
    input.dispatchEvent(new ui.dom.window.Event("change",{bubbles:true})); await tick();
    const teacher=ui.form("legacy").querySelector('[data-mapping="coachMapping"]');
    assert(teacher); assert.equal(teacher.value,"");
    teacher.value="coach"; teacher.dispatchEvent(new ui.dom.window.Event("change",{bubbles:true}));
    const student=ui.form("legacy").querySelector('[data-mapping="studentMapping"]');
    assert.equal(student.value,""); student.value="student"; student.dispatchEvent(new ui.dom.window.Event("change",{bubbles:true}));
    ui.next(operation=>Promise.resolve(ui.success(operation,{dryRun:true,valid:true,counts:{slots:1}})));
    ui.submit("legacy"); await tick();
    assert.deepEqual(ui.calls[0].command.payload.coachMapping,{old:"coach"});
    assert.deepEqual(ui.calls[0].command.payload.studentMapping,{"private-booking":"student"});
    Object.defineProperty(input,"files",{configurable:true,value:[{name:"late-private.json",size:10,text:()=>new Promise(resolve=>{release=resolve;})}]});
    input.dispatchEvent(new ui.dom.window.Event("change",{bubbles:true}));
    ui.identity({actorId:"other",role:"admin",identityCurrent:true}); await ui.controller.refresh();
    release('{"slots":[],"privateLateResult":true}'); await tick();
    assert.equal(ui.form("legacy").elements.source.value,"","Pending file read cannot repopulate a quarantined scope");
    assert.equal(ui.root.querySelector('[data-editor="studentMapping"]').textContent,"");
    assert(!ui.root.textContent.includes("Private contact"),"Scope quarantine removes private mapping labels as well as select options");
  } finally {ui.cleanup();}
}
console.log("Admin controller PASS: real DOM bindings, DTO text safety, typed rejection, async input retention, same-key uncertain retry, explicit rebase, two-phase import, destroy/identity isolation.");
