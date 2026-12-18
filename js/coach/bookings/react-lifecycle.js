import { unmountFrom } from "../../ui/react.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
function disposeCoachBookingReactViews() {
  for (const name of ["coachSlots", "coachScheduleWeekRange", "coachBookingStudentOptions", "coachRequestSummary", "coachRequestConversation", "coachRequestRecords", "coachRequestHistoryRecords"]) {
    if (elements[name]) unmountFrom(elements[name]);
  }
  document.querySelectorAll("[data-booking-react-host]").forEach(unmountFrom);
}
export {
  disposeCoachBookingReactViews
};
