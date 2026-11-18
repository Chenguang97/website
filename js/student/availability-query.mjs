import { slotSort, isCancelledBooking } from "../domain/scheduling.mjs";

export function fittingLessons(slot, selectedDuration, { lessonsForCoach, canFit }) {
  return lessonsForCoach(slot.coachId).filter((lesson) => {
    const duration = Number(lesson.duration);
    return (!selectedDuration || duration === selectedDuration) && canFit(slot, duration);
  });
}

export function servedLocations(profile, fallbackRink) {
  return profile.servedRinks?.length ? profile.servedRinks : [profile.homeRink || fallbackRink];
}

export function rinkMatches(slot, selectedRinks, { profileForCoach, fallbackRink }) {
  return slot.location === "Any served rink"
    ? servedLocations(profileForCoach(slot.coachId), fallbackRink).some((rink) => selectedRinks.has(rink))
    : selectedRinks.has(slot.location);
}

export function availableStarts(slots, { coaches, rinks, duration }, rules) {
  return slots.filter((slot) => !slot.booked && coaches.has(slot.coachId) && rinkMatches(slot, rinks, rules)
    && !rules.isBlocked(slot) && fittingLessons(slot, duration, rules).length > 0);
}

// Both calendars consume the same eligibility projection. Keep their distinct
// date policies: deriving day from week would also change the legacy timezone
// boundary behavior (reported separately in CORRECTNESS.md).
export function availabilityProjection(slots, selection, rules) {
  // Restrict the date window before invoking scheduling rules; published supply
  // can span a year and fitting itself examines the scheduling context.
  const candidates = slots.filter((slot) => slot.date === selection.date || (slot.date >= selection.from && slot.date < selection.until));
  const starts = availableStarts(candidates, selection, rules);
  return {
    week: starts.filter((slot) => slot.date >= selection.from && slot.date < selection.until),
    day: starts.filter((slot) => slot.date === selection.date).sort(slotSort),
  };
}

export function bookingHistory(slots, isPast) {
  const bookings = slots.filter((slot) => slot.booked && slot.student).sort(slotSort);
  return {
    bookings,
    upcoming: bookings.filter((slot) => !isPast(slot) && !isCancelledBooking(slot)),
    completed: bookings.filter((slot) => isPast(slot) || isCancelledBooking(slot)).sort((a, b) => slotSort(b, a)),
  };
}

// Public preview intentionally reports overlap only, without lesson-fit or
// coach/rink filters, and never returns identifying or price data.
export function publicAvailabilityWindows(slots, { now, step, hours }, isBlocked) {
  const startMinutes = now.getHours() * 60 + now.getMinutes();
  const rounded = Math.ceil(startMinutes / step) * step;
  const start = new Date(now);
  start.setHours(Math.floor(rounded / 60), rounded % 60, 0, 0);
  const end = new Date(now.getTime() + hours * 60 * 60 * 1000);
  if (start >= end) return [];
  // Parse once and reject unrelated dates before invoking the runtime rules.
  // Candidate data exists only for this projection call, never across updates.
  const projectionEnd = new Date(start.getTime() + Math.ceil((end - start) / (step * 60 * 1000)) * step * 60 * 1000);
  const candidates = slots.filter((slot) => !slot.booked).map((slot) => ({
    slot, start: new Date(`${slot.date}T${slot.start}`), end: new Date(`${slot.date}T${slot.end}`),
  })).filter((candidate) => candidate.start < projectionEnd && candidate.end > start && !isBlocked(candidate.slot));
  const windows = [];
  for (let cursor = start; cursor < end; cursor = new Date(cursor.getTime() + step * 60 * 1000)) {
    const windowEnd = new Date(cursor.getTime() + step * 60 * 1000);
    const hasOpenSlot = candidates.some((candidate) => candidate.start < windowEnd && candidate.end > cursor);
    windows.push({ date: localIsoFromDate(cursor), start: timeFromDate(cursor), end: timeFromDate(windowEnd), hasOpenSlot });
  }
  return windows;
}

function localIsoFromDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function timeFromDate(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
