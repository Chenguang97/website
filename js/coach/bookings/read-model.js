import { currentCoachId } from "../../core/config.js";
import { captureProductClock } from "../../core/product-clock.js";
import { readScheduleState } from "../../core/state.js";
import { getBookingCancellationLeadMinutes } from "../../core/scheduling-rules.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { getAppliedCoachBookingStudentKeys } from "./filter-state.js";
import { getBookingListPeriod } from "./view-state.js";
import { getCoachRequestFilter, getCoachRequestStudentScope } from "./request-state.js";
import { buildCoachBookingReadModel } from "./queries.js";

// UI operation boundary only: capture current owner facts and selections once.
// No cache, second business owner, or lifecycle/selection side effects.
export function captureCoachBookingReadModel({ weekStart = elements.exceptionCalendarWeekStart?.value || "" } = {}) {
  return buildCoachBookingReadModel({
    snapshot: readScheduleState(), coachId: currentCoachId,
    weekStart,
    studentKeys: getAppliedCoachBookingStudentKeys(),
    requestStudentKeys: getAppliedCoachBookingStudentKeys(getCoachRequestStudentScope()),
    period: getBookingListPeriod(), requestFilter: getCoachRequestFilter(),
    clock: captureProductClock(), cancellationLeadMinutes: getBookingCancellationLeadMinutes({ coachId: currentCoachId }),
  });
}
