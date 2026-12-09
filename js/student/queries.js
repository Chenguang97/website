import { isStudentService, studentProjection, studentAvailability } from "./service-data.js";
import { getBookingLessonOptions } from "../core/bookings.js";
import { readProfileState, readScheduleState } from "../core/state.js";
import { getPublishedAvailabilitySlots, getPublishedAvailabilitySource, canFitLessonFromSlot, slotOverlapsBlockedException, isPastStudentBooking } from "../core/scheduling-rules.js";
import { calendarStep, publicStudentPreviewHours, rinks } from "../core/config.js";
import { availabilityProjection, fittingLessons, bookingHistory, publicAvailabilityWindows, servedLocations } from "./availability-query.mjs";

// Only core/scheduling-rules selects the runtime scheduling context.
const publishedRules = {
  lessonsForCoach: getBookingLessonOptions,
  profileForCoach: coachId => readProfileState(coachId).saved,
  fallbackRink: rinks[0],
  canFit: (slot, duration) => canFitLessonFromSlot(slot, duration, { source: "published" }),
  isBlocked: (slot) => slotOverlapsBlockedException(slot, { source: "published" }),
};
export function getFittingLessonOptionsForStart(slot, duration = null) {
  if (isStudentService()) return (slot.offers || []).filter((offer) => !duration || Number(offer.duration) === duration).map((offer) => ({ id: offer.lessonId, name: offer.lessonName, duration: offer.duration, price: offer.price, offer }));
  return fittingLessons(slot, duration, publishedRules);
}
export function getStudentAvailability(selection) {
  if (isStudentService()) {
    const view = studentAvailability.readView(selection.from, selection.last);
    const week = view.rows.filter((row) => row.date >= selection.from && row.date < selection.until && selection.coaches.has(row.coachId) && selection.rinks.has(row.location) && getFittingLessonOptionsForStart(row, selection.duration).length);
    return { week, day: week.filter((row) => row.date === selection.date), status: view.status, loaded: view.loaded };
  }
  return availabilityProjection(getPublishedAvailabilitySlots(selection.coaches, selection.from, selection.last), selection, publishedRules);
}
export function getStudentBookingHistory(now = new Date()) {
  return bookingHistory(readScheduleState().publishedSlots, slot => isPastStudentBooking(slot, now));
}
export function getPublicAvailabilityWindows(now = new Date()) {
  if (isStudentService()) return studentProjection()?.data.availability || [];
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  const endDate = new Date(now.getTime() + publicStudentPreviewHours * 3600000);
  const end = `${endDate.getFullYear()}-${String(endDate.getMonth()+1).padStart(2,"0")}-${String(endDate.getDate()).padStart(2,"0")}`;
  const snapshot = readScheduleState();
  return publicAvailabilityWindows(getPublishedAvailabilitySlots(Object.keys(snapshot.coachProfiles), today, end), { now, step: calendarStep, hours: publicStudentPreviewHours }, publishedRules.isBlocked);
}
export function getConcreteLocationsForCoach(coachId) {
  return [...servedLocations(readProfileState(coachId).saved, rinks[0]), "Zoom"];
}
export function getStudentSlotOptions(slotIds, duration) {
  if (isStudentService()) return slotIds.map((id) => studentAvailability.find(id)).filter(Boolean).flatMap((slot) => getFittingLessonOptionsForStart(slot, duration).map((lesson) => ({ slot, lesson })));
  return slotIds.map((id) => getPublishedAvailabilitySource(id)?.slot).filter(Boolean)
    .filter((slot) => !slot.booked && !publishedRules.isBlocked(slot))
    .flatMap((slot) => getFittingLessonOptionsForStart(slot, duration).map((lesson) => ({ slot, lesson })));
}
