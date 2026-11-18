import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import fs from "node:fs";
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM } from "jsdom";
import { createDefaultProfiles, createDefaultProfile, createDefaultLessonOptions, createDefaultSlots, ensureLocationChangeDemoBookings } from "../js/core/demo-data.js";
import assert from "node:assert/strict";
import { serializeSlots, deserializeSlots, decodeSchedule } from "../js/domain/schedule-codec.mjs";
import { decodeProfiles, normalizeSchedulingData } from "../js/core/storage-codecs.js";
import { planLocalProfileInitialization, planLocalScheduleInitialization } from "../js/core/local-initialization-plans.js";
import { initializeApplicationData, initializeLocalProfileData } from "../js/core/application-bootstrap.js";
import { readLocalScheduleSnapshot, persistSchedule, persistProfiles, persistBookingRequests } from "../js/core/data-store.js";
import { writeStorageItem, storageGetItem } from "../js/core/storage-adapter.js";
import { slotsStorageKey, profileStorageKey, blockedStorageKey, bookingRequestsStorageKey, rinks } from "../js/core/config.js";

const profileDefaults = { createProfiles: createDefaultProfiles, createProfile: createDefaultProfile,
  createLessonOptions: createDefaultLessonOptions, firstRink: rinks[0] };
const scheduleDefaults = { createSlots: createDefaultSlots, migrateDemoBookings: ensureLocationChangeDemoBookings };
let values, writes, reads, removals, operations, failure, failCount, removeFailure, trace;
const storage = {
  getItem(key) { trace.push(["get", key]); reads.push(key); return values[key] ?? null; },
  setItem(key, value) { trace.push(["set", key]); operations.push(["set", key]); writes.push(key); if (failure && failCount-- > 0) throw failure; values[key] = value; },
  removeItem(key) { trace.push(["remove", key]); operations.push(["remove", key]); removals.push(key); if (removeFailure) throw removeFailure; delete values[key]; },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: new Proxy(storage, {
  ownKeys: () => Object.keys(values),
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
}) });
function reset(initial = {}) { trace = []; values = { ...initial }; writes = []; reads = []; removals = []; failure = null; failCount = 0; removeFailure = null; operations = []; }
function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
const quiet = console.warn; console.warn = () => {};
try {
  const slot = { id: "paid-booking", coachId: "maya", date: "2035-01-01", start: "09:00", end: "09:30", location: "Polar Ice Rink", booked: true, lessonPrice: 71, student: { email: "existing@example.test", unknown: [1] }, future: { value: [2] } };
  const original = structuredClone(slot);
  const legacy = [slot];
  const decoded = deserializeSlots(legacy);
  decoded[0].student.unknown.push(3);
  assert.deepEqual(slot, original, "Legacy decode must not return mutable aliases into its input");
  const extra = { futureEnvelope: { data: ["keep"] }, blockedExceptions: [], scheduling: { configs: {}, futurePlanning: { x: 1 } }, bookingRequests: [] };
  const encoded = serializeSlots(legacy, extra);
  const envelope = JSON.parse(encoded);
  assert.deepEqual(Object.keys(envelope), ["futureEnvelope", "blockedExceptions", "scheduling", "bookingRequests", "version", "slots"]);
  assert.deepEqual(envelope.slots[0].slice(0, 6), [slot.id, slot.coachId, slot.date, slot.start, slot.end, slot.location]);
  assert.deepEqual(deserializeSlots(envelope), legacy);
  assert.equal(serializeSlots(deserializeSlots(envelope), extra), encoded, "v2 roundtrip retains byte order and unknown fields");
  assert.deepEqual(slot, original);
  assert.equal(decodeSchedule("[null]").readable, false, "Malformed legacy row retains historical fallback");
  const confirmed = decodeSchedule(JSON.stringify([{ ...slot, status: "confirmed" }]));
  assert.equal(confirmed.slots[0].status, "Booked");
  assert.equal(confirmed.slots[0].availabilityLocation, slot.location);
  assert.equal(confirmed.slots[0].lessonPrice, 71);
  assert.deepEqual(normalizeSchedulingData(extra.scheduling).futurePlanning, { x: 1 });
  const profiles = decodeProfiles(JSON.stringify({ maya: { coachId: "maya", rate: 120, futureProfile: { keep: 1 } } }), profileDefaults);
  assert(profiles.migrated);
  assert.deepEqual(profiles.profiles.maya.futureProfile, { keep: 1 });

  const legacyProfile = JSON.stringify({ maya: { coachId: "maya", rate: 120, futureProfile: { keep: 1 } } });
  reset({ [profileStorageKey]: legacyProfile });
  const readOnlyProfiles = planLocalProfileInitialization(storageGetItem(profileStorageKey), profileDefaults).profiles;
  assert.deepEqual(writes, [], "Reading a legacy profile alone must not migrate storage");
  const profileStartup = initializeLocalProfileData();
  assert.deepEqual(profileStartup.coachProfiles, readOnlyProfiles);
  assert.deepEqual(writes, [profileStorageKey], "Profile-only startup writes the legacy migration once");
  assert.deepEqual(reads, [profileStorageKey, profileStorageKey], "Profile-only startup must never read schedule/request resources");
  assert.equal(profileStartup.writes[0].persisted, true);
  assert.deepEqual(Object.keys(values), [profileStorageKey], "Profile-only startup must not install slots or requests");
  assert.deepEqual(JSON.parse(values[profileStorageKey]).maya.futureProfile, { keep: 1 });
  writes = [];
  assert.deepEqual(initializeLocalProfileData().writes, []);
  assert.deepEqual(writes, [], "Repeated successful profile startup must not migrate again");

  reset();
  assert(initializeLocalProfileData().coachProfiles.maya);
  assert.deepEqual(values, {}, "Absent profiles retain the historical no-write default");
  assert.deepEqual(writes, []);
  reset({ [profileStorageKey]: legacyProfile });
  failure = Object.assign(new Error("full"), { name: "QuotaExceededError" }); failCount = Infinity;
  const profileFailure = initializeLocalProfileData();
  assert.equal(profileFailure.writes[0].persisted, false);
  assert.equal(profileFailure.writes[0].reason, "quota");
  assert.equal(values[profileStorageKey], legacyProfile, "Failed migration must preserve the original stored profile");
  assert.deepEqual(writes, [profileStorageKey]);
  assert.deepEqual(removals, []);

  // Exercise the independent public entry, with real DOM rendering and no application state import.
  const publicBundle = (await build({ entryPoints: ["js/public-profile.js"], bundle: true, write: false, platform: "browser", format: "iife", globalName: "publicEntryTest" })).outputFiles[0].text;
  const publicHtml = fs.readFileSync("coach/profile.html", "utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
  const publicPage = new JSDOM(publicHtml, { url: "https://website.test/coach/profile.html?coach=maya", runScripts: "outside-only" });
  try {
    Object.defineProperty(publicPage.window, "localStorage", { value: globalThis.localStorage });
    reset({ [profileStorageKey]: legacyProfile });
    installStaticServiceTransport(publicPage.window);
    publicPage.window.eval(publicBundle); await publicPage.window.publicEntryTest.ready;
    assert.deepEqual(writes, [profileStorageKey], "The actual public entry must explicitly persist profile migration");
    assert.deepEqual(Object.keys(values), [profileStorageKey]);
    assert(reads.every((key) => key === profileStorageKey), "Public entry must not read or install slots/requests");
    assert.deepEqual(removals, []);
    assert.equal(publicPage.window.document.getElementById("coachName").textContent, "Maya Chen");
    writes = [];
    installStaticServiceTransport(publicPage.window);
    publicPage.window.eval(publicBundle); await publicPage.window.publicEntryTest.ready;
    assert.deepEqual(writes, [], "Reloaded public entry with migrated storage must perform zero writes");
  } finally { publicPage.window.close(); }

  reset({ [slotsStorageKey]: encoded, [profileStorageKey]: JSON.stringify(profiles.profiles) });
  const before = structuredClone(values);
  planLocalScheduleInitialization(storageGetItem(slotsStorageKey), scheduleDefaults);
  planLocalProfileInitialization(storageGetItem(profileStorageKey), profileDefaults);
  readLocalScheduleSnapshot();
  assert.deepEqual(writes, [], "Every read API must perform zero writes");
  assert.deepEqual(removals, []);
  assert.deepEqual(values, before);
  const initialized = initializeApplicationData();
  assert.equal(initialized.slots[0].id, slot.id);
  assert.equal(initialized.slots[0].lessonPrice, 71);
  assert.deepEqual(writes, [], "Current v2/profile requires no initialization writes");
  assert.deepEqual(initialized.bookingRequests, []);

  const oldDemo = { ...slot, student: { email: "lena.special@example.com", name: "Old label", note: "Old note" } };
  reset({ [slotsStorageKey]: serializeSlots([oldDemo], extra), [profileStorageKey]: JSON.stringify(profiles.profiles) });
  const demoMigration = initializeApplicationData();
  assert.deepEqual(writes, [slotsStorageKey], "Explicit startup owns demo writeback");
  assert.equal(demoMigration.slots[0].student.name, "Lena Wu");
  for (const field of ["id", "date", "start", "end", "lessonPrice", "booked"]) assert.equal(demoMigration.slots[0][field], oldDemo[field]);
  assert.deepEqual(JSON.parse(values[slotsStorageKey]).futureEnvelope, extra.futureEnvelope);
  assert.equal(oldDemo.student.name, "Old label", "Startup must never mutate the original caller fixture");

  reset();
  failure = Object.assign(new Error("blocked"), { name: "SecurityError" }); failCount = Infinity;
  const unavailableStartup = initializeApplicationData();
  assert.equal(unavailableStartup.writes[0].persisted, false);
  assert.equal(unavailableStartup.writes[0].reason, "unavailable");
  assert.equal(values[slotsStorageKey], undefined);
  assert(unavailableStartup.slots.length > 0, "Unavailable storage still supplies the current session initial data");

  reset();
  const first = initializeApplicationData();
  assert.deepEqual(trace, [["get",slotsStorageKey],["set",slotsStorageKey],["get",profileStorageKey],["get",blockedStorageKey],["get",bookingRequestsStorageKey]], "Explicit planning preserves resource IO order, not just write count");
  assert.deepEqual(writes, [slotsStorageKey], "Fresh startup installs schedule exactly once");
  assert.equal(first.writes[0].persisted, true);
  assert.equal(reads.filter((key) => key === slotsStorageKey).length, 1);
  writes = [];
  initializeApplicationData();
  assert.deepEqual(writes, [], "Second startup must not reinstall existing demos");

  reset({ [slotsStorageKey]: "[]", [profileStorageKey]: JSON.stringify({ maya: { rate: 120 } }), [blockedStorageKey]: '[{"id":"legacy-block"}]', [bookingRequestsStorageKey]: '[{"id":"legacy-request"}]' });
  const migrated = initializeApplicationData();
  assert.deepEqual(migrated.slots, [], "Readable empty legacy arrays are never reset to demos");
  assert.deepEqual(writes, [profileStorageKey], "Profile migration writes exactly once; readable slots stay intact");
  assert.equal(migrated.blockedExceptions[0].id, "legacy-block");
  assert.equal(migrated.bookingRequests[0].id, "legacy-request");
  reset({ [slotsStorageKey]: "not-json" });
  initializeApplicationData();
  assert.equal(values[slotsStorageKey], "not-json", "Historical corrupt-data fallback does not reset the original stored value");
  assert.deepEqual(writes, []);

  const obsoleteKeys = ["ice-skating-coach-profiles-v1", "ice-skating-coach-booking-slots-v1", "ice-skating-coach-blocked-exceptions-v0"];
  const cleanupSeed = Object.fromEntries(obsoleteKeys.map((key) => [key, "legacy"]));
  reset({ ...cleanupSeed, [slotsStorageKey]: encoded, unrelated: "preserve" });
  assert.equal(persistProfiles(profiles.profiles).persisted, true);
  assert.deepEqual(operations, [...obsoleteKeys.map((key) => ["remove", key]), ["set", profileStorageKey]], "Cleanup retains key enumeration order and runs before the resource write");
  assert.equal(values[slotsStorageKey], encoded);
  assert.equal(values.unrelated, "preserve");
  reset({ ...cleanupSeed, [slotsStorageKey]: encoded });
  removeFailure = Object.assign(new Error("deletion blocked"), { name: "SecurityError" });
  assert.equal(persistProfiles(profiles.profiles).persisted, true, "Legacy cleanup removal failure must not abort a successful resource write");
  assert.deepEqual(operations, [...obsoleteKeys.map((key) => ["remove", key]), ["set", profileStorageKey]]);
  for (const key of obsoleteKeys) assert.equal(values[key], "legacy", "Failed cleanup leaves the persisted legacy record unchanged");

  reset({ [slotsStorageKey]: encoded, "ice-skating-coach-booking-slots-v1": "legacy", unrelated: "preserve" });
  assert.equal(persistProfiles(profiles.profiles).persisted, true);
  assert.deepEqual(JSON.parse(values[profileStorageKey]).maya.futureProfile, { keep: 1 });
  assert.equal(values["ice-skating-coach-booking-slots-v1"], undefined, "Existing cleanup still removes obsolete app versions on explicit save");
  assert.equal(values.unrelated, "preserve");
  assert.equal(persistSchedule(legacy, [], {}, extra.scheduling, []).persisted, true);
  assert.deepEqual(JSON.parse(values[slotsStorageKey]).futureEnvelope, extra.futureEnvelope);
  assert.equal(persistBookingRequests([{ id: "request" }]).persisted, true);
  assert.deepEqual(JSON.parse(values[slotsStorageKey]).futureEnvelope, extra.futureEnvelope);
  assert.equal(JSON.parse(values[slotsStorageKey]).bookingRequests[0].id, "request");
  const saved = values[slotsStorageKey];
  failure = Object.assign(new Error("full"), { name: "QuotaExceededError" }); failCount = Infinity;
  const failed = persistSchedule([{ ...slot, lessonPrice: 999 }], [], {}, {}, []);
  assert.equal(failed.persisted, false); assert.equal(failed.reason, "quota");
  assert.equal(values[slotsStorageKey], saved, "Failed persistence must leave the published schedule unchanged");
  const failedSchedule = persistSchedule(legacy, [], {}, {}, []);
  assert.equal(failedSchedule.persisted, false);
  assert.equal(failedSchedule.reason, "quota");
  assert.equal(failedSchedule.memoryFallback, true);
  assert.equal(failedSchedule.recovery, false, "No photos means no cross-resource recovery");
  const failedProfiles = persistProfiles({});
  assert.equal(failedProfiles.persisted, false);
  assert.equal(failedProfiles.reason, "quota");
  const failedRequests = persistBookingRequests([]);
  assert.equal(failedRequests.persisted, false);
  assert.equal(failedRequests.reason, "quota");
  assert.equal(values[slotsStorageKey], saved, "All failed typed writes retain the published schedule");
  assert.deepEqual(slot, original, "Failed schedule persistence must not mutate caller bookings");
  const photos = deepFreeze({
    maya: { photoUrl: "data:image/png;base64,large", future: { keep: ["original"] } },
    alex: { photoUrl: "data:image/jpeg;base64,large", future: { value: 7 } },
    sam: { photoUrl: "https://example.test/photo.jpg", future: [1, { keep: true }] },
  });
  const originalPhotos = structuredClone(photos);
  values[profileStorageKey] = JSON.stringify(photos);
  const recoveryFailure = persistSchedule(legacy, [], photos, {}, []);
  assert.equal(recoveryFailure.persisted, false);
  assert.equal(recoveryFailure.recovery.profiles.persisted, false);
  assert.equal(recoveryFailure.recovery.removal.persisted, true);
  assert.equal(recoveryFailure.recovery.trigger.reason, "quota");
  assert.deepEqual(photos, originalPhotos, "Recovery must accept deeply frozen profiles without changing caller data");
  const recoveredProfiles = recoveryFailure.recovery.recoveredProfiles;
  assert.deepEqual(recoveredProfiles, {
    ...originalPhotos,
    maya: { ...originalPhotos.maya, photoUrl: "" },
    alex: { ...originalPhotos.alex, photoUrl: "" },
  }, "The complete candidate retains other coaches and unknown fields with the old photo effect");
  assert.equal(recoveryFailure.recovery.removedPhotos, 2);
  recoveredProfiles.maya.future.keep.push("candidate edit");
  recoveredProfiles.sam.future[1].keep = false;
  assert.deepEqual(photos, originalPhotos, "Editing returned candidate nested fields must not reach the original input");
  assert.equal(values[profileStorageKey], undefined, "Documented cross-resource failure removes the old photo record");
  assert.equal(values[slotsStorageKey], saved);
  failure = Object.assign(new Error("blocked"), { name: "SecurityError" }); failCount = Infinity;
  assert.equal(writeStorageItem("unavailable", "value").reason, "unavailable");
  assert.equal(writeStorageItem("unavailable-commit", "value").persisted, false);
  assert.equal(persistProfiles({}).persisted, false);
  assert.equal(persistBookingRequests([]).persisted, false);
  const circular = {}; circular.self = circular;
  const errorLog = console.error; console.error = () => {};
  try { assert.equal(persistProfiles(circular).reason, "serialization"); }
  finally { console.error = errorLog; }
  // One quota failure followed by successful profile write and schedule retry.
  failure = Object.assign(new Error("full"), { name: "QuotaExceededError" }); failCount = 1;
  const recovered = persistSchedule(legacy, [], photos, {}, []);
  assert.equal(recovered.persisted, true);
  assert.equal(recovered.recovery.profiles.persisted, true);
  assert.equal(recovered.recovery.trigger.reason, "quota");
  assert.deepEqual(JSON.parse(values[profileStorageKey]), recovered.recovery.recoveredProfiles);
  assert.deepEqual(photos, originalPhotos);
  assert.equal(JSON.parse(values[slotsStorageKey]).slots[0][11], 71);

  // All business inputs, including future/unknown nested fields, may be owner-frozen.
  const inputs = deepFreeze({ slots: structuredClone(legacy), blocks: [{ id: "rest", future: [1] }],
    profiles: structuredClone(originalPhotos), planning: { configs: {}, future: { x: [1] } },
    requests: [{ id: "request", future: { x: [2] } }] });
  const inputsBefore = structuredClone(inputs);
  for (const scenario of ["success", "quota-retry", "quota-failure", "unavailable", "remove-failure"]) {
    reset({ [slotsStorageKey]: encoded, [profileStorageKey]: JSON.stringify(inputs.profiles) });
    if (scenario !== "success") {
      failure = Object.assign(new Error("blocked"), { name: scenario === "unavailable" ? "SecurityError" : "QuotaExceededError" });
      failCount = scenario === "quota-retry" || scenario === "remove-failure" ? 1 : Infinity;
    }
    if (scenario === "remove-failure") removeFailure = Object.assign(new Error("cannot delete"), { name: "SecurityError" });
    const result = persistSchedule(inputs.slots, inputs.blocks, inputs.profiles, inputs.planning, inputs.requests);
    assert.equal(result.persisted, ["success", "quota-retry", "remove-failure"].includes(scenario), scenario);
    assert.deepEqual(inputs, inputsBefore, `${scenario}: none of the five inputs may change`);
    if (scenario === "success") {
      assert.equal(result.recovery, null);
      assert.deepEqual(operations, [["set", slotsStorageKey]], "Successful writes must not trigger photo recovery");
    } else {
      assert.equal(result.recovery.recoveredProfiles.maya.photoUrl, "");
      assert.equal(result.recovery.recoveredProfiles.alex.photoUrl, "");
      assert.equal(result.recovery.trigger.reason, scenario === "unavailable" ? "unavailable" : "quota");
      assert.equal(result.recovery.removal.persisted, scenario !== "remove-failure");
      assert.equal(result.recovery.profiles.persisted, ["quota-retry", "remove-failure"].includes(scenario));
      assert.deepEqual(operations, [["set", slotsStorageKey], ["remove", profileStorageKey], ["set", profileStorageKey], ["set", slotsStorageKey]], "Legacy removal/write/retry order must remain exact");
    }
  }
  reset({ [slotsStorageKey]: encoded });
  failure = Object.assign(new Error("full"), { name: "QuotaExceededError" }); failCount = Infinity;
  const noPhotos = persistSchedule(inputs.slots, inputs.blocks, deepFreeze({ maya: { photoUrl: "https://example.test/photo.jpg" } }), inputs.planning, inputs.requests);
  assert.equal(noPhotos.recovery, false);
  assert.deepEqual(operations, [["set", slotsStorageKey]], "No local photos means no additional removal, write or retry");
  console.log("Storage compatibility, explicit initialization, zero-write reads and failure/recovery tests passed.");
} finally { console.warn = quiet; delete globalThis.localStorage; }
