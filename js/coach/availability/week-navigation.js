import { coachElements as elements } from "../../dom/coach-elements.js";
import { startOfWeekIso, todayIso } from "../../core/utils-data.js";
import { createDatePicker } from "../../ui/date-picker.js";

// The hidden field is the single current-week value used by both availability views.
export function setAvailabilityWeek(date) {
  elements.calendarWeekStart.value = startOfWeekIso(date || todayIso());
}

export function initializeAvailabilityWeekPicker(onWeekChange) {
  return createDatePicker({
    trigger: elements.availabilityWeekTrigger,
    popover: elements.availabilityWeekPopover,
    confirmSelection: true,
    fitViewport: true,
    idPrefix: "availabilityWeek",
    getValue: () => elements.calendarWeekStart.value,
    isValueCurrent: (selected, value) => startOfWeekIso(selected) === value,
    onSelect: (date) => {
      setAvailabilityWeek(date);
      onWeekChange();
    },
  });
}
