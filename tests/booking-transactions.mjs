import assert from "node:assert/strict";
import { cancelBookingInSchedule, changeBookingInSchedule, reserveBooking, undoBookingChange } from "../js/domain/bookings.mjs";

const open = (id, start, end, extra = {}) => ({
  id, coachId: "maya", date: "2027-01-04", start, end,
  location: "Polar Ice Rink", booked: false, ...extra,
});
const freeze = (value) => {
  Object.freeze(value);
  Object.values(value).forEach((child) => { if (child && typeof child === "object") freeze(child); });
  return value;
};
let nextId = 0;
const options = { now: new Date("2027-01-01T00:00:00Z"), createId: () => `restored-${++nextId}`, calendarStep: 30 };
const supply = freeze([
  open("a", "08:00", "08:15"), open("b", "08:15", "08:30"), open("c", "08:30", "08:45"),
  open("later", "09:00", "09:30"), open("other-coach", "08:00", "08:30", { coachId: "alex" }),
]);
const reservation = reserveBooking(supply, {
  ...supply[0], end: "08:45", booked: true, status: "Booked", location: "Arcadia Ice Arena",
  availabilityLocation: "Polar Ice Rink", student: { name: "Ada" },
});
assert.deepEqual(reservation.booking.consumedAvailabilitySlots.map((slot) => slot.id), ["a", "b", "c"]);
assert.equal(reservation.slots.filter((slot) => !slot.booked && slot.coachId === "maya").length, 1);
const cancelled = cancelBookingInSchedule(freeze(reservation.slots), "a", { role: "student", name: "Ada" }, options);
assert.equal(cancelled.booking.status, "Cancelled");
assert.equal(cancelled.booking.cancellation.actorRole, "student");
assert.deepEqual(cancelled.slots.filter((slot) => !slot.booked && slot.coachId === "maya").map((slot) => [slot.start, slot.end, slot.location]), [
  ["08:00", "08:15", "Polar Ice Rink"], ["08:15", "08:30", "Polar Ice Rink"],
  ["08:30", "08:45", "Polar Ice Rink"], ["09:00", "09:30", "Polar Ice Rink"],
]);
assert.equal(new Set(cancelled.slots.map((slot) => slot.id)).size, cancelled.slots.length, "Cancelled audit records and restored supply need distinct IDs.");
assert.equal(cancelBookingInSchedule(cancelled.slots, "a", { role: "coach", name: "Maya" }, options), null, "Cancellation must be idempotent.");

const moved = changeBookingInSchedule(reservation.slots, "a", {
  date: "2027-01-04", start: "09:00", end: "09:30", location: "Polar Ice Rink",
}, options);
assert.equal(moved.booking.id, "a");
assert.deepEqual(moved.booking.consumedAvailabilitySlots.map((slot) => slot.id), ["later"]);
assert.equal(moved.slots.filter((slot) => !slot.booked && slot.coachId === "maya").length, 3, "Moving a booking restores all original supply.");
const sameTime = changeBookingInSchedule(reservation.slots, "a", {
  date: "2027-01-04", start: "08:00", end: "08:45", location: "Polar Ice Rink",
}, options);
assert.equal(sameTime.slots.filter((slot) => !slot.booked && slot.coachId === "maya").length, 1, "A location-only change must not reopen occupied time.");

const legacy = { ...open("legacy", "10:00", "11:00"), booked: true, status: "Booked", consumedAvailabilitySlots: [open("legacy-tail", "10:30", "11:00")] };
const restoredLegacy = cancelBookingInSchedule(freeze([legacy]), "legacy", { role: "coach", name: "Maya" }, options);
assert.deepEqual(restoredLegacy.slots.filter((slot) => !slot.booked).map((slot) => [slot.start, slot.end]), [["10:00", "10:30"], ["10:30", "11:00"]], "Existing stored bookings must remain cancellable.");
assert.equal(supply[0].booked, false, "Business transitions must not mutate their inputs.");

const broadSupply = freeze([open("window", "08:00", "10:00")]);
const partial = reserveBooking(broadSupply, { ...broadSupply[0], start: "08:15", end: "09:00", booked: true, status: "Booked" });
assert.deepEqual(partial.slots.filter((slot) => !slot.booked).map((slot) => [slot.start, slot.end]), [["08:00", "08:15"], ["09:00", "10:00"]], "A short lesson must leave the rest of a longer open window available.");
const second = reserveBooking(partial.slots, { ...open("second", "09:00", "09:30"), booked: true, status: "Booked" });
const partialCancelled = cancelBookingInSchedule(second.slots, "window", { role: "coach", name: "Maya" }, options);
assert(!partialCancelled.slots.some((slot) => !slot.booked && slot.start < "09:30" && slot.end > "09:00"), "Cancelling one lesson must not restore supply over an adjacent booking.");
const undone = undoBookingChange(second.slots, broadSupply, partial.slots);
assert(undone.some((slot) => slot.id === "second" && slot.booked), "Undo must preserve bookings created after the operation being undone.");
assert(!undone.some((slot) => slot.id === "window" && slot.booked));
assert(!undone.some((slot) => !slot.booked && slot.start < "09:30" && slot.end > "09:00"), "Undo cannot reopen time occupied by a later booking.");
assert.equal(undoBookingChange(partialCancelled.slots, broadSupply, partial.slots), null, "Undo must refuse to overwrite a booking changed by another operation.");
console.log("Booking transaction tests passed (supply restoration, proposals, legacy data, immutability).");
