import assert from "node:assert/strict";
import vm from "node:vm";
import { build } from "./fixtures/owner-build.mjs";

const slotKey = "ice-skating-coach-booking-slots-v12";
const profileKey = "ice-skating-coach-profiles-v2";
const date = "2035-01-08";
const plain = value => JSON.parse(JSON.stringify(value));
const code = (await build({
  stdin: {
    contents: `export * from './js/core/state.js'; export * from './js/core/bookings.js'; export * from './js/core/availability-operations.js';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: "iife", globalName: "recoveryTest",
})).outputFiles[0].text;

for (const operation of ["book", "publish"]) {
  for (const failureName of ["QuotaExceededError", "SecurityError"]) {
    for (const retrySucceeds of [true, false]) {
      const supply = { id: "supply", coachId: "maya", date, start: "08:00", end: "09:00", location: "Polar Ice Rink", booked: false };
      const stored = new Map([
        [slotKey, JSON.stringify([supply])],
        [profileKey, JSON.stringify({ maya: { coachId: "maya", photoUrl: "data:image/png;base64,original", unknown: { keep: [1] } } })],
      ]);
      let active = false, attempts = 0;
      const io = [];
      const sandbox = vm.createContext({
        URL, URLSearchParams, console: { warn() {}, error() {} },
        localStorage: {
          getItem: key => stored.get(key) ?? null,
          setItem(key, value) {
            if (active) {
              io.push(`set:${key}`);
              attempts += 1;
              if (!retrySucceeds || attempts === 1) {
                const error = new Error("simulated storage failure"); error.name = failureName; throw error;
              }
            }
            stored.set(key, value);
          },
          removeItem(key) { if (active) io.push(`remove:${key}`); stored.delete(key); },
        },
      });
      vm.runInContext(code, sandbox);
      const api = sandbox.recoveryTest;
      assert.equal(api.publishAvailabilityDraft().ok, true, "Canonicalize the initial legacy fixture before simulating write failures.");
      const before = api.readProfileState("maya");
      assert.equal(before.saved.photoUrl, "data:image/png;base64,original");
      if (operation === "publish") {
        const result = api.addCoachOpenAvailability("maya", [{ date, start: "14:07", end: "15:13", location: "Polar Ice Rink" }], { mode: "dates", start: date, end: date });
        assert.equal(result.ok, true, result.message);
      }
      active = true;
      const result = operation === "book"
        ? api.bookLesson({ slotId: "supply", lessonId: api.getBookingLessonOptions("maya").find(lesson => lesson.duration === 30).id, student: { name: "QA" }, location: "Polar Ice Rink" }, new Date("2035-01-01T00:00:00Z"))
        : api.publishAvailabilityDraft();
      assert.equal(result.ok, retrySucceeds);
      assert.equal(api.readProfileState("maya").saved.photoUrl, "", "Only the owner explicitly receives the preserved legacy recovery effect, including failed retries.");
      assert.equal(before.saved.photoUrl, "data:image/png;base64,original", "Previously returned readonly views cannot be retroactively changed.");
      assert.deepEqual(plain(api.readProfileState("maya").saved.unknown), { keep: [1] });
      assert.deepEqual(io, [`set:${slotKey}`, `remove:${profileKey}`, `set:${profileKey}`, `set:${slotKey}`]);
      const state = api.readScheduleState();
      if (operation === "book") assert.equal(state.publishedSlots.some(slot => slot.booked), retrySucceeds);
      else assert.equal(api.readAvailabilityChanges().dirty, !retrySucceeds);
    }
  }
}
console.log("Storage recovery ownership PASS: eight actual booking/publication success/failure cases, frozen prior views, explicit profile effects and preserved legacy IO.");
