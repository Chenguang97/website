import { looseMinuteOf } from "./calendar-primitives.mjs";

const identity = ({ id, coachId, date, start, end, location }) => ({
  id, coachId, date, start, end, location, availabilityLocation: location,
});
// Constructors and receipt display projections share these exact record shapes.
// IDs, saved lesson selection and clock remain explicit caller inputs.
export function createAvailabilitySlot(input) {
  const { note, lesson } = input;
  return { ...identity(input), note, lessonId: lesson.id, lessonName: lesson.name,
    lessonDuration: lesson.duration, lessonPrice: lesson.price, booked: false, student: null };
}
export function createOptimizationSlot(input) {
  const { lesson, planningSource } = input;
  return { ...identity(input), booked: false, lessonName: lesson.name,
    lessonDuration: lesson.duration, lessonPrice: lesson.price, planningSource };
}
// Persisted pre-cleanup optimizer rows contain no separate display-kind tag.
// This compatibility recognizer is used only without owner-held construction
// provenance; it does not authorize arbitrary unsent metadata or prices.
function legacyDisplayKind(local) {
  return local && ["generated", "manual"].includes(local.planningSource)
    && !Object.hasOwn(local, "lessonId") && !Object.hasOwn(local, "student")
    && looseMinuteOf(local.end) > looseMinuteOf(local.start)
    && looseMinuteOf(local.end) - looseMinuteOf(local.start) <= 15 ? "optimization" : "range";
}
export function availabilityDisplayDefaults({ local, submitted, coachId, profile, lesson, constructionKind }) {
  const kind = constructionKind || legacyDisplayKind(local);
  const selected = kind === "optimization" ? profile.lessonOptions?.[0] : lesson;
  // The full factory projection also covers known absent/empty-note display
  // defaults. Only fields equal to the local record are admitted by the caller.
  return selected ? createAvailabilitySlot({ ...submitted, coachId, note: submitted.note || "", lesson: selected }) : null;
}
