import { h, Fragment, renderInto, unmountFrom, createPortal } from "../ui/react.js";
import { renderedCalendarTimeRange } from "../ui/calendar-time-range.mjs";
import { captureCoachBookingReadModel } from "./bookings/read-model.js";
import { addDaysIso, minutesFromTime } from "../core/utils-data.js";
import { hasBookingLocationChanged } from "../core/scheduling-rules.js";
import { formatLocationLabel, formatLocationShortLabel } from "../ui/display.js";
import { getBookedRinkColor } from "./calendar-colors.js";
import { getAvailabilityLocation } from "../domain/scheduling.mjs";
function getCoachCalendarBookingLabel(slot, studentName = slot?.student?.name || "学生") {
  const actualLocation = formatLocationLabel(slot.location);
  const availabilityLocation = formatLocationLabel(getAvailabilityLocation(slot));
  const availabilityLabel = hasBookingLocationChanged(slot) ? "该时段开放冰场" : "原开放地点";
  return `${studentName}，${slot.start}–${slot.end}，${availabilityLabel}：${availabilityLocation}，实际授课地点：${actualLocation}`;
}
function renderCoachBookingBlocks({ calendar, weekStart, filtersStudents = false, enablesDetails = false, readModel = captureCoachBookingReadModel({ weekStart }) }) {
  let host = calendar.querySelector(":scope > [data-booking-react-host]");
  if (!host) {
    host = document.createElement("span");
    host.hidden = true;
    host.dataset.bookingReactHost = "";
    calendar.append(host);
  }
  const bookings = [];
  const { start: displayStart, end: displayEnd } = renderedCalendarTimeRange(calendar);
  const weekDates = Array.from({ length: 7 }, (_, index) => addDaysIso(weekStart, index));
  readModel.weekBookings.forEach((slot) => {
    const slotStart = minutesFromTime(slot.start);
    const slotEnd = minutesFromTime(slot.end);
    const clippedStart = Math.max(displayStart, slotStart);
    const clippedEnd = Math.min(displayEnd, slotEnd);
    const overlapsBlock = readModel.blocksOn(slot.date).some((block) => slotStart < minutesFromTime(block.end) && slotEnd > minutesFromTime(block.start));
    if (clippedEnd <= clippedStart || overlapsBlock) return;
    const isFiltered = filtersStudents && !readModel.matchesStudent(slot);
    const hasDetailsAction = enablesDetails && !isFiltered;
    const props = {};
    const duration = slotEnd - slotStart;
    const studentName = slot.student?.name || "学生";
    const fullLabel = getCoachCalendarBookingLabel(slot, enablesDetails ? studentName : "已预约");
    const locationChanged = !isFiltered && hasBookingLocationChanged(slot);
    props.className = `coach-calendar-booking${isFiltered ? " is-filtered" : ""}${enablesDetails ? "" : " is-availability-booking"}${duration <= 30 ? " is-compact" : ""}${duration < 30 ? " is-short" : ""}${locationChanged ? " has-location-change" : ""}`;
    props.style = { gridColumn: String(weekDates.indexOf(slot.date) + 2), gridRow: `${2 + clippedStart - displayStart} / span ${clippedEnd - clippedStart}`, "--booking-accent": getBookedRinkColor(slot.location) };
    props["aria-label"] = isFiltered ? `${slot.start}–${slot.end} 已占用（其他学生预约）` : fullLabel;
    props.title = props["aria-label"];
    props.key = slot.id;
    if (hasDetailsAction) {
      props.type = "button";
      props["data-slot-id"] = slot.id;
    }
    bookings.push(h(hasDetailsAction ? "button" : "div", props,
      h(BookingContents, { isFiltered, enablesDetails, studentName, locationChanged, slot })));
  });
  renderInto(host, createPortal(h(Fragment, null, bookings), calendar));
  // Watermarks are reinserted by the shared grid projector. Keep overlays last
  // on every paint, including when React correctly reuses their existing nodes.
  calendar.querySelectorAll(":scope > .coach-calendar-booking").forEach(block => calendar.append(block));
}
function BookingContents({ isFiltered, enablesDetails, studentName, locationChanged, slot }) {
  return h(Fragment, null,
      h("div", { className: "coach-calendar-booking-primary" },
      h("strong", null, isFiltered ? "已占用" : enablesDetails ? studentName : "已预约"), locationChanged && h("span", { className: "coach-calendar-location-change" }, "另约场地")),
      h("div", { className: "coach-calendar-booking-meta" },
      h("span", { className: "coach-calendar-booking-time" }, `${slot.start}–${slot.end}`), !isFiltered && h("span", { className: "coach-calendar-booking-rink" }, formatLocationShortLabel(slot.location))));
}
export {
  getCoachCalendarBookingLabel,
  renderCoachBookingBlocks
};
