import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { build } from "./fixtures/owner-build.mjs";

const { outputFiles } = await build({
  stdin: { contents: `
    export * from "./js/core/bookings.js";
    export * from "./js/core/booking-requests.js";
    export * from "./js/core/booking-undo.js";
    export * from "./js/core/scheduling-transactions.js";
    export * from "./js/core/state.js";
  `, resolveDir: path.resolve(".") }, bundle: true, write: false, format: "iife", globalName: "testApi",
});
const slotKey = "ice-skating-coach-booking-slots-v12";
const date = "2035-01-08", now = new Date("2035-01-01T00:00:00Z");
const slot = (id, start, end, extra = {}) => ({ id, coachId: "maya", date, start, end, location: "Polar Ice Rink", availabilityLocation: "Polar Ice Rink", booked: false, ...extra });
function app() {
  const stored = new Map([[slotKey, "[]"]]);
  let fail = false;
  const localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => { if (fail) throw new Error("Storage failure"); stored.set(key, value); },
    removeItem: (key) => stored.delete(key),
  };
  const context = vm.createContext({ localStorage, console: { warn() {}, error() {} }, URL, URLSearchParams });
  vm.runInContext(outputFiles[0].text, context);
  const api = context.testApi;
  const supply = [slot("morning", "08:00", "09:00"), slot("afternoon", "14:00", "15:00")];
  api.fixture.installDraftSlots(supply);
  assert(api.publishAvailabilityDraft().ok);
  return { api, stored, failStorage(value) { fail = value; } };
}

for (const mode of ["ordinary", "request"]) {
  const { api, stored, failStorage } = app();
  const lesson = api.getBookingLessonOptions("maya").find((item) => item.duration === 30);
  const savedConfig = JSON.stringify(api.fixture.inspect().publishedScheduling);
  api.fixture.installProfileDraft({ ...api.readProfileState("maya").saved, lessonOptions: [{ ...lesson, price: 1 }] });
  api.fixture.installDraftSlots([api.fixture.inspect().slots[0], { ...api.fixture.inspect().slots[1], location: "Arcadia Ice Arena" }, slot("private-supply", "16:00", "16:30")]);
  api.addAvailabilityBlocks([{ id: "private-rest", coachId: "maya", date, start: "17:00", end: "17:30" }]);
  api.setSchedulingConfig("maya", { ...api.getSchedulingConfig(), sameRinkGap: 7 });

  const request = {
    id: "request", type: "new-booking", coachId: "maya", student: { name: "Ada" }, status: "negotiating", waitingFor: "coach", acceptedBy: ["student"],
    expiresAt: "2035-01-07T00:00:00Z", proposal: { version: 1, date, start: "08:00", end: "08:30", location: "Polar Ice Rink", duration: 30, price: 60 }, events: [],
  };
  api.fixture.installRequests([request]);
  const act = () => mode === "ordinary"
    ? api.bookLesson({ slotId: "morning", lessonId: lesson.id, location: "Polar Ice Rink", student: { name: "Ada" } }, now)
    : api.acceptCoachBookingRequest("request", now);
  const snapshot = JSON.stringify(api.fixture.inspect()), storageBefore = stored.get(slotKey);
  failStorage(true);
  const failed = act();
  assert.equal(mode === "ordinary" ? failed.ok : failed.accepted, false);
  assert.equal(JSON.stringify(api.fixture.inspect()), snapshot, "A failed booking must leave draft, published state, request and undo history unchanged.");
  assert.equal(stored.get(slotKey), storageBefore);
  failStorage(false);
  const success = act();
  assert.equal(mode === "ordinary" ? success.ok : success.accepted, true, JSON.stringify(success));
  assert.equal(JSON.stringify(api.fixture.inspect().publishedScheduling), savedConfig, "Booking with automatic planning disabled must not publish a draft rule.");
  assert.equal(api.fixture.inspect().publishedSlots.find((item) => item.id === "afternoon").location, "Polar Ice Rink");
  assert.equal(api.fixture.inspect().slots.find((item) => item.id === "afternoon").location, "Arcadia Ice Arena");
  assert(api.fixture.inspect().slots.some((item) => item.id === "private-supply"));
  assert(!api.fixture.inspect().publishedSlots.some((item) => item.id === "private-supply"));
  assert.equal(api.fixture.inspect().publishedBlockedExceptions.length, 0);
  assert.equal(api.fixture.inspect().blockedExceptions.length, 1);
  assert.equal(api.fixture.inspect().hasUnsavedSchedulingChanges, true);
  assert.equal(api.fixture.inspect().hasUnsavedAvailabilityChanges, true);
  assert(!JSON.parse(stored.get(slotKey)).blockedExceptions.length);
  const booking = api.fixture.inspect().publishedSlots.find((item) => item.booked);
  assert.equal(booking.lessonPrice, mode === "ordinary" ? lesson.price : 60, "Booking must use the saved lesson or agreed proposal, never a profile draft.");
  const cancelled = api.cancelBooking(booking.id, { role: "coach", name: "Maya" }, now);
  assert.equal(cancelled.ok, true);
  assert.equal(api.fixture.inspect().publishedSlots.find((item) => item.id === booking.id).status, "Cancelled");
  assert.equal(api.fixture.inspect().slots.find((item) => item.id === "afternoon").location, "Arcadia Ice Arena");
  const undo = api.fixture.inspect().undoStack.at(-1);
  const cancelledState = JSON.stringify(api.fixture.inspect());
  failStorage(true);
  assert.equal(api.restoreBookingUndo(undo).ok, false);
  assert.equal(JSON.stringify(api.fixture.inspect()), cancelledState, "A failed undo must preserve both saved data and editing drafts.");
  failStorage(false);
  assert(api.restoreBookingUndo(undo).ok);
  assert.equal(api.fixture.inspect().publishedSlots.find((item) => item.id === booking.id).status, "Booked");
  assert.equal(api.fixture.inspect().publishedBlockedExceptions.length, 0, "Undo must not publish a rest draft.");
}

{
  const { api, stored, failStorage } = app();
  api.fixture.installDraftSlots([...api.fixture.inspect().slots, slot("private", "16:00", "16:30")]);

  const storedSchedule = JSON.parse(stored.get(slotKey));
  storedSchedule.slots = [slot("remote", "10:00", "10:30", { booked: true, status: "Booked", student: { name: "Remote" } })];
  // The persisted v2 envelope uses compact rows; legacy arrays remain supported.
  stored.set(slotKey, JSON.stringify(storedSchedule.slots));
  assert(api.refreshLocalScheduleFacts());
  assert(api.fixture.inspect().slots.some((item) => item.id === "private"));
  assert(api.fixture.inspect().slots.some((item) => item.id === "remote" && item.booked));
  assert(!api.fixture.inspect().publishedSlots.some((item) => item.id === "private"));
  api.fixture.installRequests([{ id: "reply", coachId: "maya", status: "negotiating", proposal: { date, start: "10:00" }, expiresAt: "2035-01-07T00:00:00Z", events: [] }]);
  const beforeReply = JSON.stringify(api.fixture.inspect().bookingRequests);
  failStorage(true);
  assert.equal(api.addCoachBookingRequestMessageResult("reply", "Maya", "Hello", now).ok, false);
  assert.equal(JSON.stringify(api.fixture.inspect().bookingRequests), beforeReply, "Failed replies must not appear saved in memory.");
}
console.log("Booking state tests passed (ordinary/request parity, failure isolation, cancellation, undo, external facts).");

{
  const { api } = app();
  const first = slot("fixed-a", "11:30", "12:00", { booked: true, status: "Booked" });
  api.fixture.installDraftSlots([first, slot("too-close", "12:20", "13:20", { location: "Arcadia Ice Arena" }), slot("later", "14:00", "15:00")]);
  api.fixture.installDraftPlanning({ ...api.readScheduleState().scheduling, blocks: [{ id: "reserved-rest", coachId: "maya", date, start: "14:00", end: "14:30", kind: "rest", source: "lunch", purpose: "lunch" }] });
  api.publishAvailabilityDraft().ok;
  const lesson = api.getBookingLessonOptions("maya").find((item) => item.duration === 30);
  const before = JSON.stringify(api.fixture.inspect().publishedSlots);
  const failed = api.bookLesson({ slotId: "too-close", lessonId: lesson.id, location: "Arcadia Ice Arena", student: { name: "Ada" } }, now);
  assert.equal(failed.ok, false, "Ordinary bookings must check travel before acceptance even before automatic optimization has been enabled.");
  assert.equal(JSON.stringify(api.fixture.inspect().publishedSlots), before);
  const restFailure = api.bookLesson({ slotId: "later", lessonId: lesson.id, location: "Polar Ice Rink", student: { name: "Ada" } }, now);
  assert.equal(restFailure.ok, false, "Already reserved lunch cannot be sold as ordinary availability.");
  const preservedBlocks = JSON.stringify(api.fixture.inspect().publishedScheduling.blocks);
  // External legacy facts are retained and diagnosed, never 'repaired' by moving bookings.
  const external = [...api.fixture.inspect().publishedSlots, slot("legacy-b", "12:20", "12:50", { location: "Arcadia Ice Arena", booked: true, status: "Booked" })];
  assert(api.persistBookingSchedule({ slots: external }).ok);
  assert.equal(JSON.stringify(api.fixture.inspect().publishedSlots), JSON.stringify(external));
  assert.equal(JSON.stringify(api.fixture.inspect().publishedScheduling.blocks), preservedBlocks, "Booking checks cannot publish new lunch or commute blocks.");
  assert(api.fixture.inspect().publishedScheduling.suggestions.some((item) => item.issues.some((issue) => issue.message.includes("通勤少 10 分钟"))));
}
console.log("Booking day checks passed (preflight travel/rest, unchanged published plans, persistent exact travel deficits).");
