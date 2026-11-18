import { getAvailabilityLocation, isActiveBooking, rangesOverlap, slotSort } from "./scheduling.mjs";
import { reconcileAvailabilityDraft } from "./schedule-draft.mjs";

const copy = (value) => JSON.parse(JSON.stringify(value));
import { recordMinuteOf as minuteOf, timeOf } from "./calendar-primitives.mjs";

function overlaps(a, b) {
  return a.coachId === b.coachId && a.date === b.date
    && rangesOverlap(minuteOf(a.start), minuteOf(a.end), minuteOf(b.start), minuteOf(b.end));
}

// Both ordinary bookings and agreed proposals consume the same availability.
// Keep the original supply so cancellation can restore it independently of the
// booked lesson's duration and actual teaching location.
export function reserveBooking(slots, booking) {
  const sources = slots.filter((slot) => !slot.booked && overlaps(slot, booking));
  const consumedIds = new Set(sources.map((slot) => slot.id));
  const consumed = sources.map((slot) => ({
    ...slot, start: timeOf(Math.max(minuteOf(slot.start), minuteOf(booking.start))),
    end: timeOf(Math.min(minuteOf(slot.end), minuteOf(booking.end))),
  }));
  const remainders = sources.flatMap((slot) => [
    minuteOf(slot.start) < minuteOf(booking.start)
      ? { ...slot, id: `${slot.id}:before:${booking.start}`, end: booking.start } : null,
    minuteOf(slot.end) > minuteOf(booking.end)
      ? { ...slot, id: `${slot.id}:after:${booking.end}`, start: booking.end } : null,
  ].filter(Boolean));
  const nextBooking = { ...copy(booking), consumedAvailabilitySlots: copy(consumed) };
  return {
    booking: nextBooking,
    slots: [...slots.filter((slot) => slot.id !== booking.id && !consumedIds.has(slot.id)), ...remainders, nextBooking].sort(slotSort),
  };
}

export function releaseBookingAvailability(slots, booking, { createId, calendarStep }) {
  const consumed = copy(booking.consumedAvailabilitySlots || []);
  // Older stored bookings did not retain their first availability slot.
  if (!consumed.some((slot) => slot.start === booking.start)) {
    consumed.unshift({
      id: booking.id, coachId: booking.coachId, date: booking.date,
      start: booking.start, end: timeOf(minuteOf(booking.start) + calendarStep),
      location: getAvailabilityLocation(booking), availabilityLocation: getAvailabilityLocation(booking),
      note: booking.note, lessonId: booking.lessonId, lessonName: booking.lessonName,
      lessonDuration: booking.lessonDuration, lessonPrice: booking.lessonPrice,
    });
  }
  const ids = new Set([booking.id, ...slots.map((slot) => slot.id)]);
  const restored = [];
  for (const source of consumed) {
    if (slots.some((slot) => !slot.booked && slot.id === source.id)) continue;
    const slot = { ...source, booked: false, student: null };
    if (ids.has(slot.id)) slot.id = createId();
    ids.add(slot.id);
    restored.push(slot);
  }
  return [...slots, ...restored].sort(slotSort);
}

export function cancelBookingInSchedule(slots, bookingId, actor, { now, createId, calendarStep }) {
  const booking = slots.find((slot) => slot.id === bookingId && isActiveBooking(slot));
  if (!booking) return null;
  const at = now.toISOString();
  const cancelled = {
    ...copy(booking), status: "Cancelled", consumedAvailabilitySlots: [],
    cancellation: { actorRole: actor.role, actorName: actor.name, at },
    cancelledAt: at, cancelledBy: actor.role,
    notifications: [...(booking.notifications || []), {
      type: "booking-cancelled", channel: "demo-event", actorRole: actor.role,
      message: `Demo 提示：${actor.name} 已取消预约，未发送真实通知。`, at,
    }],
  };
  const released = releaseBookingAvailability(slots, booking, { createId, calendarStep });
  return { booking: cancelled, slots: released.map((slot) => slot.id === bookingId ? cancelled : slot) };
}

export function changeBookingInSchedule(slots, bookingId, changes, options) {
  const original = slots.find((slot) => slot.id === bookingId && isActiveBooking(slot));
  if (!original) return null;
  const released = releaseBookingAvailability(slots.filter((slot) => slot.id !== bookingId), original, options);
  const source = released.find((slot) => !slot.booked && slot.coachId === original.coachId
    && slot.date === changes.date && minuteOf(slot.start) <= minuteOf(changes.start)
    && minuteOf(slot.end) > minuteOf(changes.start));
  return reserveBooking(released, {
    ...original, ...changes, id: original.id, coachId: original.coachId,
    availabilityLocation: source ? getAvailabilityLocation(source) : changes.location,
  });
}

export function undoBookingChange(current, before, after) {
  const oldBookings = new Map(before.filter((slot) => slot.booked).map((slot) => [slot.id, slot]));
  const newBookings = new Map(after.filter((slot) => slot.booked).map((slot) => [slot.id, slot]));
  const changedIds = new Set([...oldBookings.keys(), ...newBookings.keys()].filter((id) => JSON.stringify(oldBookings.get(id)) !== JSON.stringify(newBookings.get(id))));
  for (const id of changedIds) {
    const latest = current.find((slot) => slot.id === id && slot.booked);
    if (JSON.stringify(latest) !== JSON.stringify(newBookings.get(id))) return null;
  }
  const bookings = [
    ...current.filter((slot) => slot.booked && !changedIds.has(slot.id)),
    ...before.filter((slot) => slot.booked && changedIds.has(slot.id)),
  ];
  return reconcileAvailabilityDraft(current, after, [...before.filter((slot) => !slot.booked), ...bookings]);
}
