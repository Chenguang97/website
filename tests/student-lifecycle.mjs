import { confirmStudentDate, stageStudentDate } from './fixtures/student-date-picker.mjs';
import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from "jsdom";

const bundle = async (contents) => (await build({ stdin: { contents, resolveDir: path.resolve(".") }, bundle: true, write: false, format: "iife", globalName: "studentTest" })).outputFiles[0].text;
const studentBundle = await bundle(`
  import { ready as productEntryReady } from "./js/student-entry.js"; window.productEntryReady = productEntryReady;
  export { initializeStudentApp } from "./js/student/app.js";
  export * from "./js/student/filter-controls.js";
  export * from "./js/student/view-state.js";
  export * from "./js/student/render.js";
  export * from "./js/core/state.js";
`);
const loginBundle = await bundle('import { ready as productEntryReady } from "./js/student-login-entry.js"; window.productEntryReady = productEntryReady;');
async function page(file, query, source) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (error) => { if (!error.message.includes("Could not parse CSS")) errors.push(error); });
  const dom = new JSDOM(fs.readFileSync(file, "utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ""), { url: `https://example.test/${file}${query}`, runScripts: "outside-only", virtualConsole: vc });
  const w = dom.window, NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ["2035-01-01T07:00:00"])); } static now() { return new NativeDate("2035-01-01T07:00:00").getTime(); } };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.confirm = () => true;
  w.localStorage.setItem("ice-skating-coach-booking-slots-v12", "[]");
  installStaticServiceTransport(w);
  w.eval(source); await w.productEntryReady;
  return { dom, w, doc: w.document, errors };
}
for (const access of ["&access=full", ""]) {
  const { dom, w, doc, errors } = await page("student/index.html", `?coach=alex${access}`, studentBundle);
  assert.deepEqual([...doc.querySelectorAll('input[name="studentCoachFilter"]:checked')].map((el) => el.value), ["alex"]);
  assert(doc.querySelector("#studentCoachChips").textContent.includes("Alex Rivera"));
  assert.equal(new URL(doc.querySelector("#studentLoginPrompt").href).searchParams.get("coach"), "alex");
  assert.equal(doc.querySelector("#studentControls").classList.contains("is-hidden"), !access);
  assert.equal(doc.querySelector('.student-tab-panel.active').dataset.studentContent, "studentBookPanel");
  if (!access) {
    assert(doc.querySelector(".public-calendar-card"));
    assert(!/Alex Rivera|\$/.test(doc.querySelector("#studentSlots").textContent));
  }
  const api = w.studentTest;
  const first = api.initializeStudentApp();
  assert.equal(api.initializeStudentApp(), first, "Mount must be idempotent.");
  if (access) {
    const $ = (selector) => { const el = doc.querySelector(selector); assert(el, selector); return el; };
    const change = (el, value) => { el.value = value; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const date = "2035-01-08";
    api.fixture.installDraftSlots([{ id: "life-slot", coachId: "alex", date, start: "09:00", end: "11:00", location: "Polar Ice Rink", booked: false, futureMetadata: { preserve: [1, 2] } }]);
    assert(api.publishAvailabilityDraft().ok);
    confirmStudentDate(doc, date);
    $('[data-view-mode="day"]').click();
    // Keep an unapplied checkbox change and date draft across subscription rebuild.
    $('input[name="studentCoachFilter"][value="maya"]').click();
    stageStudentDate(doc, "2035-01-09");
    const view = $("#studentDayAvailability").innerHTML;
    const selection = Array.from(api.getStudentFilterInputs("studentCoachFilter"));
    const displayed = Array.from(api.readAppliedStudentFilters().coaches);
    const business = JSON.stringify(api.fixture.inspect().publishedSlots);
    first.destroy(); first.destroy();
    doc.body.click();
    assert.equal(api.getStudentDateDraft(), "2035-01-09", "Destroyed document listeners must not discard the date draft.");
    $('[data-view-mode="week"]').click();
    assert.equal(api.getStudentViewMode(), "day", "Destroyed action listener must not switch views.");
    $('[data-student-filter-panel="coach"]').click();
    assert.equal($("#studentDayAvailability").innerHTML, view, "Destroyed Apply listener must not refresh.");
    $('[data-student-panel="studentAccountPanel"]').click();
    assert.equal(doc.documentElement.dataset.activeStudentPanel, "studentBookPanel", "Destroyed tab listener must not navigate.");
    const second = api.initializeStudentApp();
    assert.notEqual(second, first);
    first.destroy(); // An old controller cannot dispose a newer mount.
    assert.equal(api.initializeStudentApp(), second);
    assert.equal($("#studentDayAvailability").innerHTML, view);
    assert.equal(api.getStudentDateDraft(), "2035-01-09");
    assert.deepEqual(Array.from(api.getStudentFilterInputs("studentCoachFilter")), selection);
    assert.deepEqual(Array.from(api.readAppliedStudentFilters().coaches), displayed);
    assert.equal(JSON.stringify(api.fixture.inspect().publishedSlots), business);
    let closes = 0;
    const closeDialog = $("#bookingDialog").close;
    $("#bookingDialog").close = function () { closes++; closeDialog.call(this); };
    $("#bookingDialog").showModal();
    $("#closeDialog").click();
    assert.equal(closes, 1, "Anonymous close handlers must be released before remount.");
    // Exactly one tab persistence and one week navigation after repeated mounts.
    let writes = 0;
    const setItem = w.Storage.prototype.setItem;
    w.Storage.prototype.setItem = function (...args) { writes++; return setItem.apply(this, args); };
    $('[data-student-panel="studentBookingsPanel"]').click();
    assert.equal(writes, 1);
    $('[data-student-panel="studentBookPanel"]').click();
    $('[data-view-mode="week"]').click();
    const oldDate = api.getStudentSelectedDate();
    $('[data-action="student-week"][data-offset="7"]').click();
    assert.equal(api.getStudentSelectedDate(), "2035-01-15", "One click must navigate one week.");
    assert.notEqual(api.getStudentSelectedDate(), oldDate);
    $('[data-action="student-week"][data-offset="-7"]').click();
    $('.student-time-option').click();
    $('#studentSlotOptionsList [data-id="life-slot"]').click();
    change($("#studentEmail"), "life@example.test"); change($("#studentNote"), "Keep my draft");
    second.destroy();
    const formState = $("#bookingForm").innerHTML;
    $("#bookingForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(api.fixture.inspect().publishedSlots.find((s) => s.id === "life-slot").booked, false, "Destroyed submit must do nothing.");
    const third = api.initializeStudentApp();
    assert.equal($("#bookingForm").innerHTML, formState);
    assert.equal($("#studentNote").value, "Keep my draft");
    let storageWrites = 0;
    w.Storage.prototype.setItem = function (...args) { if (args[0] === "ice-skating-coach-booking-slots-v12") storageWrites++; return setItem.apply(this, args); };
    $("#bookingForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(storageWrites, 1, "A real booking submit must commit exactly once after remount.");
    const booked = api.fixture.inspect().publishedSlots.find((s) => s.id === "life-slot");
    assert(booked.booked); assert.equal(booked.student.note, "Keep my draft");
    assert.equal(JSON.stringify(booked.futureMetadata), '{"preserve":[1,2]}');
    const bookedSnapshot = JSON.stringify(booked);
    third.destroy();
    const undo = () => doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    undo(); assert.equal(JSON.stringify(api.fixture.inspect().publishedSlots.find((s) => s.id === "life-slot")), bookedSnapshot);
    const fourth = api.initializeStudentApp();
    undo(); assert.equal(api.fixture.inspect().publishedSlots.find((s) => s.id === "life-slot").booked, false);
    assert.equal(api.fixture.inspect().undoStack.length, 0, "Booking must create one undo operation.");
    fourth.destroy();
  } else first.destroy();
  assert.equal(errors.length, 0, errors.map(String).join("\n"));
  dom.window.close();
}
const login = await page("student/login/index.html", "?coach=sam", loginBundle);
assert.equal(login.doc.querySelector('input[type="hidden"][name="coach"]').value, "sam");
for (const link of login.doc.querySelectorAll('a[href*="../index.html"]')) {
  if (new URL(link.href).pathname.endsWith('/student/index.html')) assert.equal(new URL(link.href).searchParams.get("coach"), "sam");
}
assert.equal(new URL(login.doc.querySelector('a[data-demo-only]').href).searchParams.get("access"), "full");
assert.equal(login.doc.querySelector("[data-auth-submit]").type, "submit");
assert.equal(login.errors.length, 0); login.dom.window.close();
console.log("Student lifecycle/context passed: explicit coach URL selection, login propagation, idempotent mount, destroy/reinit preserves selections/forms, detached listeners inert, real navigation/booking/undo exactly once.");
