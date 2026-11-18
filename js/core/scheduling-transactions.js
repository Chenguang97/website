import { readServiceContext } from "./config.js";
import { readScheduleState, receivePublishedSchedule, receiveStorageRecovery } from "./state.js";
import { persistSchedule, readLocalScheduleSnapshot } from "./data-store.js";
import { buildBookingScheduleEffects } from "./scheduling-rules.js";

function scheduleSignature(slots, scheduling, blockedExceptions) {
  return JSON.stringify([slots.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))), scheduling, blockedExceptions], (_key, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] != null).map((key) => [key, value[key]]));
  });
}

export function refreshLocalScheduleFacts() {
  if (readServiceContext().service) return false;
  const stored = readLocalScheduleSnapshot();
  if (!stored) return false;
  const changed = scheduleSignature(stored.slots, stored.scheduling, stored.blockedExceptions)
    !== scheduleSignature(readScheduleState().publishedSlots, readScheduleState().publishedScheduling, readScheduleState().publishedBlockedExceptions);
  if (changed) receivePublishedSchedule(stored);
  return changed;
}

// Callers calculate a candidate from published data. Persist the complete next
// snapshot before exposing it to the application; failures need no rollback.
export function persistBookingSchedule({ slots, requests = readScheduleState().bookingRequests }) {
  const previous = readScheduleState().publishedSlots;
  const publishedSlots = slots.slice();
  const publishedPlanning = { ...readScheduleState().publishedScheduling };
  const oldBookings = new Map(previous.filter((slot) => slot.booked).map((slot) => [slot.id, slot]));
  const newBookings = new Map(slots.filter((slot) => slot.booked).map((slot) => [slot.id, slot]));
  const affected = new Map();
  for (const id of new Set([...oldBookings.keys(), ...newBookings.keys()])) {
    const before = oldBookings.get(id), after = newBookings.get(id);
    const facts = (item) => item && [item.coachId, item.date, item.start, item.end, item.location, item.booked, item.status];
    if (JSON.stringify(facts(before)) === JSON.stringify(facts(after))) continue;
    for (const booking of [before, after].filter(Boolean)) {
      if (!affected.has(booking.coachId)) affected.set(booking.coachId, new Set());
      affected.get(booking.coachId).add(booking.date);
    }
  }
  for (const [coachId, datesSet] of affected) {
    const dates = [...datesSet];
    const effects = buildBookingScheduleEffects(coachId, publishedSlots, publishedPlanning, dates);
    publishedPlanning.suggestions = [...publishedPlanning.suggestions.filter((item) => item.coachId !== coachId || !dates.includes(item.date)), ...effects.suggestions];
  }
  const blockedExceptions = readScheduleState().publishedBlockedExceptions;
  const persistence = persistSchedule(publishedSlots, blockedExceptions, readScheduleState().coachProfiles, publishedPlanning, requests);
  receiveStorageRecovery(persistence);
  if (!persistence.persisted) return { ok: false, reason: "storage", message: "预约保存失败，原安排已保留，请重试。", persistence };
  receivePublishedSchedule({ slots: publishedSlots, scheduling: publishedPlanning, blockedExceptions, requests });
  return { ok: true, persistence };
}
