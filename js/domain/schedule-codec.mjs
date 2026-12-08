import { applyAvailabilityClosures } from './availability-closures.mjs';
// Pure v2/legacy schedule wire codec. No config, demo, storage or DOM dependencies.
const copy = (value) => JSON.parse(JSON.stringify(value));
const compactSlotFields = [
  "id",
  "coachId",
  "date",
  "start",
  "end",
  "location",
  "availabilityLocation",
  "note",
  "lessonId",
  "lessonName",
  "lessonDuration",
  "lessonPrice",
  "booked",
  "student",
];
const compactSlotFieldSet = new Set(compactSlotFields);

function serializeSlots(slots, extra = {}) {
  return JSON.stringify({
    ...extra,
    version: 2,
    slots: applyAvailabilityClosures(slots, extra.scheduling).map((slot) => {
      const row = compactSlotFields.map((field) => slot[field] ?? null);
      const extra = Object.fromEntries(Object.entries(slot).filter(([field]) => !compactSlotFieldSet.has(field)));
      if (Object.keys(extra).length) row.push(extra);
      return row;
    }),
  });
}

function deserializeSlots(parsed) {
  if (Array.isArray(parsed)) return copy(parsed);
  if (parsed?.version !== 2 || !Array.isArray(parsed.slots)) return null;
  return copy(parsed.slots).map((row) => {
    if (!Array.isArray(row)) return null;
    const slot = {};
    compactSlotFields.forEach((field, index) => {
      if (row[index] !== null && row[index] !== undefined) slot[field] = row[index];
    });
    const extra = row[compactSlotFields.length];
    return extra && typeof extra === "object" && !Array.isArray(extra) ? { ...slot, ...extra } : slot;
  }).filter(Boolean);
}

function decodeSchedule(stored) {
  let parsed;
  try {
    parsed = JSON.parse(stored);
  } catch {
    // Historical fallback; no reset write.
  }
  const envelope = parsed?.version === 2 ? parsed : null;
  try {
    const slots = deserializeSlots(parsed);
    return {
      envelope,
      readable: Boolean(slots),
      slots: slots ? applyAvailabilityClosures(slots, envelope?.scheduling).map((slot) => ({ ...slot,
        status: String(slot.status || "").toLocaleLowerCase() === "confirmed" ? "Booked" : slot.status,
        availabilityLocation: slot.availabilityLocation || slot.location,
      })) : null,
    };
  } catch {
    return { envelope, readable: false, slots: null };
  }
}
export { serializeSlots, deserializeSlots, decodeSchedule };
