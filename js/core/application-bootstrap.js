import { readServiceContext, requireServiceProjection } from "./config.js";
import { slotsStorageKey, profileStorageKey, blockedStorageKey, bookingRequestsStorageKey, rinks } from "./config.js";
import { createDefaultProfiles, createDefaultProfile, createDefaultLessonOptions, createDefaultBookingRequests, createDefaultSlots, ensureLocationChangeDemoBookings } from "./demo-data.js";
import { slotSort } from "../domain/scheduling.mjs";
import { storageGetItem, writeStorageItem } from "./storage-adapter.js";
import { normalizeSchedulingData, decodeLegacyArray } from "./storage-codecs.js";
import { planLocalProfileInitialization, planLocalScheduleInitialization } from "./local-initialization-plans.js";

function profileDefaults() {
  return { createProfiles: createDefaultProfiles, createProfile: createDefaultProfile,
    createLessonOptions: createDefaultLessonOptions, firstRink: rinks[0] };
}
// Public local profiles migrate only that resource, without installing schedules.
export function initializeLocalProfileData() {
  if (readServiceContext().service) throw new Error("本地资料初始化不能读取服务来源。");
  const plan = planLocalProfileInitialization(storageGetItem(profileStorageKey), profileDefaults());
  const writes = plan.writeBack === null ? [] : [writeStorageItem(profileStorageKey, plan.writeBack)];
  return { coachProfiles: plan.profiles, writes };
}
function initializeLocalApplicationData() {
  const schedule = planLocalScheduleInitialization(storageGetItem(slotsStorageKey), {
    createSlots: createDefaultSlots, migrateDemoBookings: ensureLocationChangeDemoBookings,
  });
  // Preserve historical resource IO ordering: schedule write, then profile read /
  // migration write, then legacy fallback reads. This is not a cross-key transaction.
  const writes = schedule.writeBack === null ? [] : [writeStorageItem(slotsStorageKey, schedule.writeBack)];
  const profiles = initializeLocalProfileData();
  writes.push(...profiles.writes);
  const blockedExceptions = Array.isArray(schedule.envelope?.blockedExceptions)
    ? schedule.envelope.blockedExceptions : decodeLegacyArray(storageGetItem(blockedStorageKey), []);
  const bookingRequests = Array.isArray(schedule.envelope?.bookingRequests)
    ? schedule.envelope.bookingRequests : readLocalRequests(schedule.slots);
  return { slots: schedule.slots, scheduling: normalizeSchedulingData(schedule.envelope?.scheduling),
    blockedExceptions, bookingRequests, coachProfiles: profiles.coachProfiles, writes };
}
function readLocalRequests(slots) {
  const fallback = createDefaultBookingRequests(slots.slice().sort(slotSort));
  return decodeLegacyArray(storageGetItem(bookingRequestsStorageKey), fallback);
}
// Source dispatch is explicit. Confirmed service data never enters local plans or IO.
export function initializeApplicationData() {
  if (!readServiceContext().service) return initializeLocalApplicationData();
  const data = requireServiceProjection();
  return { slots: data.slots || [], scheduling: normalizeSchedulingData(data.scheduling),
    blockedExceptions: data.blockedExceptions || [], bookingRequests: data.bookingRequests || [],
    coachProfiles: data.coachProfiles || {}, writes: [] };
}
