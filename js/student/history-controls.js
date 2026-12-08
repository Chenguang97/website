import { studentElements as elements } from "../dom/student-elements.js";
import { addDaysIso } from "../core/utils-data.js";
import { readStudentHistoryState, changeStudentHistory } from "./history-state.js";
import { readStudentHistoryModel } from "./history-query.js";
import { renderStudentOwnBookings } from "./history-render.js";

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
    else if ('historyPage' in button.dataset) changeStudentHistory({ page: Number(button.dataset.historyPage) });
    else if ('historyWeek' in button.dataset) changeStudentHistory({ date: Number(button.dataset.historyWeek) === 0 ? readStudentHistoryModel({ ...state, date: '' }).date : addDaysIso(model.week, Number(button.dataset.historyWeek)), range: 'week' });
    else return;
  }
  renderStudentOwnBookings();
}
