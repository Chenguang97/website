import { getBookingStatusLabel } from "../ui/booking-status.js";
import { getStudentBookingHistory } from './queries.js';
import { isStudentService, studentCoach } from './service-data.js';
import { canCancelBooking } from '../core/scheduling-rules.js';
import { isCancelledBooking } from '../domain/scheduling.mjs';
import { getCoach, todayIso } from '../core/utils-data.js';
import { studentHistoryView } from './history-view.mjs';
export function readStudentHistoryModel(selection, now = new Date()) {
  const service = isStudentService();
  const history = getStudentBookingHistory(now);
  const upcoming = new Set(history.upcoming.map(slot => slot.id));
  const rows = history.bookings.map(slot => {
    const cancelled = isCancelledBooking(slot), past = !cancelled && !upcoming.has(slot.id);
    return { slot, coach: (service ? studentCoach(slot.coachId) : getCoach(slot.coachId)).name, category: cancelled ? 'cancelled' : past ? 'completed' : 'upcoming', statusLabel: getBookingStatusLabel({ status: slot.status, past, cancelled }), editable: !cancelled && !past, cancellable: !cancelled && !past && (service || canCancelBooking(slot, now)), service };
  });
  // Reuse the existing pure week projection for both surfaces. Its legacy
  // range/calendarDate arguments are adapters, never a second UI state owner.
  const model = studentHistoryView(rows, { ...selection, range: 'week', calendarDate: selection.date, page: 0 }, todayIso(0, now));
  return { ...model, total: model.rows.length };
}
