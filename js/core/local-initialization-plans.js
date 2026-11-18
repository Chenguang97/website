import { decodeSchedule, serializeSlots } from "../domain/schedule-codec.mjs";
import { decodeProfiles } from "./storage-codecs.js";

// Pure resource plans. Defaults/migrations are explicit application policies;
// reading storage and applying writeBack belong to application-bootstrap only.
export function planLocalScheduleInitialization(stored, defaults) {
  const decoded = decodeSchedule(stored);
  const slots = decoded.slots || defaults.createSlots();
  let writeBack = null;
  if (!stored) writeBack = serializeSlots(slots);
  else if (decoded.readable && defaults.migrateDemoBookings(slots)) {
    writeBack = serializeSlots(slots, decoded.envelope || {});
  }
  return { slots, envelope: decoded.envelope, writeBack };
}
export function planLocalProfileInitialization(stored, defaults) {
  const decoded = decodeProfiles(stored, defaults);
  return { profiles: decoded.profiles,
    writeBack: decoded.migrated ? JSON.stringify(decoded.profiles) : null };
}
