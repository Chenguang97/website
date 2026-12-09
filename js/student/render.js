import { studentWelcomeView, renderStudentWelcome } from "./welcome.js";
import { productClient } from "../service/runtime.js";
import { isStudentService } from "./service-data.js";
import { rememberStudentCalendarViewport, restoreStudentCalendarViewport } from "./calendar-viewport.js";
import { studentHasFullAccess } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { addDaysIso, nextWeekdayIso, startOfWeekIso } from "../core/utils-data.js";
import { getStudentSelectedDate, getStudentViewMode } from "./view-state.js";
import { readAppliedStudentFilters, readDraftStudentFilters } from "./filter-controls.js";
import { getStudentAvailability, getPublicAvailabilityWindows } from "./queries.js";
import { renderStudentOwnBookings } from "./history-render.js";
import { renderStudentAccessState, renderStudentViewModeButtons, renderStudentDayAvailability, renderPublicStudentCalendar, renderStudentViewDateRange, renderFullStudentCalendar } from "./calendar-render.js";

export function renderStudentPage() {
  renderStudentWelcome(elements, studentWelcomeView({ user: productClient.readSession()?.user, service: isStudentService(), fullAccess: studentHasFullAccess }));
  renderStudentSlots();
  renderStudentOwnBookings();
}

export function renderStudentSlots() {
  rememberStudentCalendarViewport();
  renderStudentAccessState();
  renderStudentViewModeButtons();
  if (!studentHasFullAccess) {
    renderStudentDayAvailability([]);
    renderPublicStudentCalendar(getPublicAvailabilityWindows());
    return;
  }
  const filters = readAppliedStudentFilters() || readDraftStudentFilters();
  const selectedDate = getStudentSelectedDate() || nextWeekdayIso();
  const weekStart = startOfWeekIso(selectedDate);
  const { week, day, status, loaded } = getStudentAvailability({ ...filters, date: selectedDate, from: weekStart, until: addDaysIso(weekStart, 7), last: addDaysIso(weekStart, 6) });
  if (elements.studentQueryMessage) elements.studentQueryMessage.textContent = status || "";
  renderStudentViewDateRange(selectedDate, weekStart);
  renderStudentDayAvailability(day, selectedDate, { unloaded: loaded === false });
  if (getStudentViewMode() === "day") {
    elements.studentSlots.innerHTML = "";
    restoreStudentCalendarViewport(`day:${selectedDate}`, { loaded: loaded !== false });
    return;
  }
  if (elements.studentDayAvailability) {
    elements.studentDayAvailability.innerHTML = "";
    elements.studentDayAvailability.classList.add("is-hidden");
  }
  renderFullStudentCalendar(weekStart, week, { unloaded: loaded === false });
  restoreStudentCalendarViewport(`week:${weekStart}`, { loaded: loaded !== false });
}
