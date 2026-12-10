import { createDatePicker, createDatePickerTemplate } from '../ui/date-picker.js';
import { createLiquidSwitchMotion } from '../ui/liquid-switch-motion.js';
import { studentElements as elements } from "../dom/student-elements.js";
import { addDaysIso, todayIso } from "../core/utils-data.js";
import { readStudentHistoryState, changeStudentHistory } from "./history-state.js";
import { readStudentHistoryModel } from "./history-query.js";
import { renderStudentOwnBookings } from "./history-render.js";

let motion = null;
export function mountStudentHistoryControls(scope) {
  if (!readStudentHistoryState().calendarDate) changeStudentHistory({ calendarDate: readStudentHistoryModel(readStudentHistoryState()).date });
  const picker = createDatePicker({
    trigger: elements.studentHistoryDateTrigger, popover: elements.studentHistoryDatePopover,
    template: createDatePickerTemplate(elements.studentHistoryDateTrigger.ownerDocument), idPrefix: 'studentHistory',
    confirmSelection: true, fitViewport: true,
    getValue: () => readStudentHistoryState().calendarDate,
    onSelect(date) { changeStudentHistory({ calendarDate: date }); renderStudentOwnBookings(); },
  });
  scope.add(() => picker.destroy());
  scope.listen(elements.studentHistoryCalendarNavigation, 'click', handleStudentHistoryEvent);
  const buttons = [...elements.studentHistoryControls.querySelectorAll('[data-history-view]')];
  const owned = typeof window.requestAnimationFrame === 'function' ? createLiquidSwitchMotion(buttons, { id: 'student-history-liquid', className: 'student-history-liquid', dynamicLayout: true, selectedAttribute: 'aria-pressed' }) : null;
  motion = owned;
  scope.listen(buttons[0].parentElement, 'keydown', event => {
    const index = buttons.indexOf(event.target); if (index < 0) return;
    const next = event.key === 'ArrowRight' ? (index + 1) % buttons.length : event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : -1;
    if (next >= 0) { event.preventDefault(); buttons[next].focus(); buttons[next].click(); }
  });
  scope.add(() => { owned?.destroy(); if (motion === owned) motion = null; });
}

export function handleStudentHistoryEvent(event) {
  const target = event.target;
  if (event.type === 'change') {
    if (target === elements.studentHistoryStatus) changeStudentHistory({ status: target.value });
    else if (target === elements.studentHistoryRange) changeStudentHistory({ range: target.value });
    else if (target === elements.studentHistoryDate && target.value) changeStudentHistory({ date: target.value, range: 'week' });
    else return;
  } else {
    const button = target.closest('button'); if (!button) return;
    const state = readStudentHistoryState(), model = readStudentHistoryModel(state);
    if (button.dataset.historyView) changeStudentHistory({ view: button.dataset.historyView });
    else if ('historyCalendarStep' in button.dataset) changeStudentHistory({ calendarDate: Number(button.dataset.historyCalendarStep) === 0 ? todayIso() : addDaysIso(model.week, Number(button.dataset.historyCalendarStep)) });
    else if ('historyPage' in button.dataset) changeStudentHistory({ page: Number(button.dataset.historyPage) });
    else if ('historyWeek' in button.dataset) changeStudentHistory({ date: Number(button.dataset.historyWeek) === 0 ? readStudentHistoryModel({ ...state, date: '' }).date : addDaysIso(model.week, Number(button.dataset.historyWeek)), range: 'week' });
    else return;
  }
  renderStudentOwnBookings();
  const button = event.target.closest('[data-history-view]');
  if (button) motion?.animate(button);
}
