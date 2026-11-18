import assert from "node:assert/strict";
import { exportSavedLocalApplicationData } from "../js/core/data-store.js";
import { connectServiceSource, slotsStorageKey, profileStorageKey, blockedStorageKey, bookingRequestsStorageKey } from "../js/core/config.js";
import { serializeSlots, deserializeSlots } from "../js/domain/schedule-codec.mjs";
import { readStorageItemResult, storageGetItem, writeStorageItem } from "../js/core/storage-adapter.js";
let mode = "uninitialized";
connectServiceSource({ readContext: () => ({ mode, service: mode === "service" }), readSession: () => null, readBootstrap: () => null, readPublicCoachProfiles: () => [] });
const reads = [], writes = [], removes = [];
const slot = { id: "old-booking", coachId: "old-coach", date: "2035-01-08", start: "09:07", end: "09:39", booked: true, location: "Rink", lessonPrice: 73, student: { name: "Person", email: "private@example.test", future: [1] }, extra: { keep: [2] } };
const profiles = { "old-coach": { rate: 60, basePriceUnitMinutes: 30, photoUrl: "data:image/png;base64,private-photo", lessonOptions: [{ id: "lesson", duration: 32, price: 73, future: [3] }], future: { retained: true } } };
const raw = {
  [slotsStorageKey]: serializeSlots([slot], { envelopeUnknown: { keep: 4 }, scheduling: { configs: {}, future: [5] }, blockedExceptions: [{ id: "primary-block" }], bookingRequests: [{ id: "primary-request" }] }),
  [profileStorageKey]: JSON.stringify(profiles), [blockedStorageKey]: '[{"id":"old-fallback-block","future":6}]', [bookingRequestsStorageKey]: '[{"id":"old-fallback-request","future":7}]', unrelated: "must not read",
};
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{ getItem(key){reads.push(key);return raw[key]??null;},setItem(key,value){writes.push([key,value]);},removeItem(key){removes.push(key);} }});
try {
  assert.deepEqual(reads,[],"Importing exporter must not read storage");
  assert.equal(exportSavedLocalApplicationData().ok,false); assert.deepEqual(reads,[],"Uninitialized source cannot probe old-origin records");
  mode="service"; assert.equal(exportSavedLocalApplicationData().ok,false); assert.deepEqual(reads,[],"Service source must never read local business keys");
  mode="demo";
  const before=JSON.stringify(raw), result=exportSavedLocalApplicationData();
  assert.equal(result.ok,true); assert.equal(result.readyForImport,true);
  assert.deepEqual(reads,[slotsStorageKey,profileStorageKey,blockedStorageKey,bookingRequestsStorageKey]);
  assert.deepEqual(writes,[]);assert.deepEqual(removes,[]);assert.equal(JSON.stringify(raw),before);
  assert.equal(result.backup.source.version,2,"Use the existing single v2 codec, not a second row schema");
  assert.deepEqual(deserializeSlots(result.backup.source),[slot]);
  assert.deepEqual(result.backup.source.coachProfiles,profiles);
  assert.deepEqual(result.backup.source.blockedExceptions,[{id:"primary-block"}]);
  assert.deepEqual(result.backup.source.scheduling.future,[5]);
  assert.deepEqual(result.backup.source.envelopeUnknown,{keep:4});
  assert.equal(result.backup.privateTrace.rawByKey[blockedStorageKey],raw[blockedStorageKey],"Unused old key remains exactly in private backup trace");
  assert.equal(result.backup.privateTrace.rawByKey[bookingRequestsStorageKey],raw[bookingRequestsStorageKey]);
  assert.equal(JSON.parse(result.text).source.coachProfiles["old-coach"].photoUrl,profiles["old-coach"].photoUrl);
  result.backup.source.coachProfiles["old-coach"].future.retained=false;assert.equal(JSON.stringify(raw),before,"Returned backup is detached");
  raw[slotsStorageKey]=JSON.stringify([slot]);const legacy=exportSavedLocalApplicationData();assert.deepEqual(deserializeSlots(legacy.backup.source),[slot]);assert.deepEqual(legacy.backup.source.blockedExceptions,[{id:"old-fallback-block",future:6}]);
  raw[profileStorageKey]="malformed private text";const damaged=exportSavedLocalApplicationData();assert.equal(damaged.ok,true);assert.equal(damaged.readyForImport,false);assert.equal(damaged.backup.privateTrace.rawByKey[profileStorageKey],"malformed private text");
  raw[profileStorageKey]=JSON.stringify({"old-coach":{photoUrl:"x".repeat(11*1024*1024)}});assert.equal(exportSavedLocalApplicationData().code,"backup-too-large","Oversized export must reject, never silently truncate");
  assert.deepEqual(writes,[]);assert.deepEqual(removes,[]);
  // Strict reads must never substitute a previous session-only fallback for durable data.
  const durable = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem() { throw new Error("blocked read"); },
    setItem() { throw new Error("blocked write"); },
    removeItem() { throw new Error("must not remove"); },
  } });
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(writeStorageItem(profileStorageKey, "session-only").persisted, false); }
  finally { console.warn = warn; }
  assert.equal(storageGetItem(profileStorageKey), "session-only", "Old fallback contract remains unchanged");
  assert.deepEqual(readStorageItemResult(profileStorageKey), { ok: false, reason: "unavailable" });
  assert.equal(exportSavedLocalApplicationData().code, "backup-read-failed");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked getter"); } });
  assert.deepEqual(readStorageItemResult(profileStorageKey), { ok: false, reason: "unavailable" });
  assert.equal(exportSavedLocalApplicationData().code, "backup-read-failed");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: durable });
  assert.deepEqual(readStorageItemResult("missing-key"), { ok: true, value: null });
  raw[profileStorageKey] = JSON.stringify(profiles);
  assert.equal(readStorageItemResult(profileStorageKey).value, raw[profileStorageKey], "Durable value wins over existing fallback");
  let keys = [];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem(key) { keys.push(key); if (key === profileStorageKey) throw new Error("one resource inaccessible"); return raw[key] ?? null; },
    setItem() { assert.fail("Strict export must not write"); },
    removeItem() { assert.fail("Strict export must not remove"); },
  } });
  const unreadable = exportSavedLocalApplicationData();
  assert.equal(unreadable.ok, false); assert.equal(unreadable.backup, undefined);
  assert.deepEqual(keys, [slotsStorageKey, profileStorageKey], "Stop at the first unreliable whitelisted resource");
  assert.deepEqual(writes, []); assert.deepEqual(removes, []);
  console.log("Admin export PASS: explicit source guard/known-key zero writes, single-codec legacy/v2 roundtrip, photos/unknown/private raw retention, detached output, damaged and size limits.");
} finally { delete globalThis.localStorage; }
