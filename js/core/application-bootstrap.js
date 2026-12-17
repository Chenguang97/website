import { decodeSchedule, serializeSlots } from "../domain/schedule-codec.mjs";
import { readServiceContext, requireServiceProjection } from "./config.js";
import { slotsStorageKey, profileStorageKey, blockedStorageKey, bookingRequestsStorageKey, rinks } from "./config.js";
import { createDefaultProfiles, createDefaultProfile, createDefaultLessonOptions, createDefaultBookingRequests, createStudentDemoRequests, createDefaultSlots, ensureLocationChangeDemoBookings } from "./demo-data.js";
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
  const storedSchedule = storageGetItem(slotsStorageKey);
  const schedule = planLocalScheduleInitialization(storedSchedule, {
    createSlots: createDefaultSlots, migrateDemoBookings: ensureLocationChangeDemoBookings,
  });
  // Preserve historical resource IO ordering: schedule write, then profile read /
  // migration write, then legacy fallback reads. This is not a cross-key transaction.
  const writes = schedule.writeBack === null ? [] : [writeStorageItem(slotsStorageKey, schedule.writeBack)];
  const profiles = initializeLocalProfileData();
  writes.push(...profiles.writes);
  const blockedExceptions = Array.isArray(schedule.envelope?.blockedExceptions)
    ? schedule.envelope.blockedExceptions : decodeLegacyArray(storageGetItem(blockedStorageKey), []);
  let bookingRequests = Array.isArray(schedule.envelope?.bookingRequests)
    ? schedule.envelope.bookingRequests : readLocalRequests(schedule.slots);
  if (readServiceContext().mode === 'demo' && !readServiceContext().publicView && (!storedSchedule || decodeSchedule(storedSchedule).readable) && !schedule.envelope?.studentRequestDemoVersion) {
    const ids = new Set(bookingRequests.map(request => request.id));
    bookingRequests = bookingRequests.concat(createStudentDemoRequests(schedule.slots).filter(request => !ids.has(request.id)));
    // Preserve existing v2 slot rows byte-for-byte; only append request metadata.
    const envelope = schedule.envelope || JSON.parse(serializeSlots(schedule.slots));
    const write = writeStorageItem(slotsStorageKey, JSON.stringify({ ...envelope, studentRequestDemoVersion: 1, bookingRequests }));
    writes.push(write);
  }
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
