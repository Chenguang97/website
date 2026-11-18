import { applyStudentFilters, renderStudentLessonDurationFilter } from './filter-controls.js';
import { studentElements as elements } from '../dom/student-elements.js';
import { studentHasFullAccess } from '../core/config.js';
import { addDaysIso, nextWeekdayIso, startOfWeekIso } from '../core/utils-data.js';
import { getStudentSelectedDate, cancelStudentDateDraft } from './view-state.js';
import { isStudentService, studentAvailability } from './service-data.js';
import { renderStudentSlots, renderStudentPage } from './render.js';

// Controller-only side effect. Render/query modules never invoke this operation.
export function loadStudentCalendarWindow() {
  if (!isStudentService() || !studentHasFullAccess) return;
  const from = startOfWeekIso(getStudentSelectedDate() || nextWeekdayIso());
  return studentAvailability.loadWindow(from, addDaysIso(from, 6));
}
export function refreshStudentCalendar() {
  void loadStudentCalendarWindow();
  applyCalendarRefresh();
  renderStudentSlots();
}

// The legacy interaction policy belongs to explicit refresh events, never paint
// or availability receipts. Outside clicks do not call this transition.
function applyCalendarRefresh() {
  if (!studentHasFullAccess) return;
  renderStudentLessonDurationFilter(applyStudentFilters());
  cancelStudentDateDraft();
  elements.studentDateFilter.value = getStudentSelectedDate() || nextWeekdayIso();
}

export function refreshStudentPage() {
  applyCalendarRefresh();
  renderStudentPage();
}
