import { createDatePicker, createDatePickerTemplate } from '../ui/date-picker.js';
import { studentElements as elements } from '../dom/student-elements.js';
import { getStudentDateDraft, getStudentSelectedDate, setStudentDateDraft, cancelStudentDateDraft } from './view-state.js';
import { nextWeekdayIso } from '../core/utils-data.js';
import { applyStudentDateSelection } from './actions.js';

// The student keeps its existing date owner. Shared UI owns only the calendar view.
export function mountStudentDateNavigation(scope) {
  const picker = createDatePicker({
    trigger: elements.studentDateTrigger, popover: elements.studentDatePopover,
    template: createDatePickerTemplate(elements.studentDateTrigger.ownerDocument),
    idPrefix: 'studentCalendar', confirmSelection: true, fitViewport: true,
    getValue: () => getStudentDateDraft() || getStudentSelectedDate() || nextWeekdayIso(),
    onDraftChange: setStudentDateDraft,
    onClose(reason) { if (reason !== 'destroy') cancelStudentDateDraft(); },
    onSelect: applyStudentDateSelection,
  });
  scope.add(() => picker.destroy());
}
