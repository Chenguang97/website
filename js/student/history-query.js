import { getBookingStatusLabel } from "../ui/booking-status.js";
import { getStudentBookingHistory } from './queries.js';
import { isStudentService, studentCoach, studentProjection } from './service-data.js';
import { canCancelBooking } from '../core/scheduling-rules.js';
import { getCancellationEligibility, formatCancellationLead } from '../domain/booking-policy.mjs';
import { captureProductClock } from '../core/product-clock.js';
import { isCancelledBooking } from '../domain/scheduling.mjs';
import { getCoach, todayIso, addDaysIso } from '../core/utils-data.js';
import { studentHistoryView } from './history-view.mjs';
// Service bookings follow the coach's published cancellation window, the same
// rule the server enforces, so the student is never offered a doomed cancel.
function serviceCancellation(slot, now) {
  try {
    const clock = captureProductClock(now);
    const lead = studentProjection()?.data.coachProfiles?.[slot.coachId]?.cancellationLeadMinutes;
    return getCancellationEligibility({ ...slot, booked: true }, clock.at, lead, clock.instant);
  } catch { return { allowed: true }; }
}
export function readStudentHistoryModel(selection, now = new Date()) {
  const service = isStudentService();
  const history = getStudentBookingHistory(now);
  const upcoming = new Set(history.upcoming.map(slot => slot.id));
  const rows = history.bookings.map(slot => {
    const cancelled = isCancelledBooking(slot), past = !cancelled && !upcoming.has(slot.id);
    const cancellation = !cancelled && !past && service ? serviceCancellation(slot, now) : null;
    const cancelNote = cancellation?.reason === 'inside-policy-window' ? `开课前 ${formatCancellationLead(cancellation.leadMinutes)}内不能自助取消，如需变动请申请调整。` : '';
    return { slot, coach: (service ? studentCoach(slot.coachId) : getCoach(slot.coachId)).name, category: cancelled ? 'cancelled' : past ? 'completed' : 'upcoming', statusLabel: getBookingStatusLabel({ status: slot.status, past, cancelled }), editable: !cancelled && !past, cancellable: !cancelled && !past && (service ? cancellation.allowed : canCancelBooking(slot, now)), cancelNote, service };
  });
  // Reuse the existing pure week projection for both surfaces. Its legacy
  // range/calendarDate arguments are adapters, never a second UI state owner.
  const model = studentHistoryView(rows, { ...selection, range: 'week', calendarDate: selection.date, page: 0 }, todayIso(0, now));
  // The list stays week-scoped; say when later weeks still hold upcoming lessons.
  const weekEnd = addDaysIso(model.week, 6);
  const laterUpcoming = ['completed', 'cancelled'].includes(model.status) ? 0 : rows.filter(row => row.category === 'upcoming' && row.slot.date > weekEnd).length;
  return { ...model, total: model.rows.length, laterUpcoming };
}
