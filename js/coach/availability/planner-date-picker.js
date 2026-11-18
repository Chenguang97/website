import { createControlScope } from '../../ui/control-lifecycle.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { createCoachDatePicker } from '../date-picker.js';
import { todayIso } from '../../core/utils-data.js';
import { datesInRange } from "../../domain/calendar-primitives.mjs";
const owners = new WeakMap();
export function initializePlannerDatePickers() {
  const root = elements.coachPlannerFrom.ownerDocument;
  if (owners.has(root)) return owners.get(root);
  const scope = createControlScope(), pickers = new Map();
  let destroyed = false;
  for (const suffix of ['From', 'To']) {
    const input = elements[`coachPlanner${suffix}`];
    const picker = createCoachDatePicker({
      trigger: elements[`coachPlanner${suffix}Trigger`], popover: elements[`coachPlanner${suffix}Popover`],
      anchor: input.parentElement, template: elements.coachDatePickerTemplate, idPrefix: `coachPlanner${suffix}`,
      getValue: () => input.value,
      getMin: () => suffix === 'To' && datesInRange(elements.coachPlannerFrom.value, elements.coachPlannerFrom.value).length ? elements.coachPlannerFrom.value : todayIso(),
      onSelect: (date) => {
        input.value = date;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    pickers.set(suffix, picker);
    // Opening from the text field must leave typing available.
    scope.listen(input, 'click', () => picker.open({ focusCalendar: false }));
    scope.listen(input, 'keydown', (event) => {
      if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); picker.open(); }
    });
  }
  const controller = {
    open(suffix, options) { pickers.get(suffix)?.open(options); },
    close() { pickers.forEach(picker => picker.close({ restoreFocus: false })); },
    destroy() {
      if (destroyed) return;
      destroyed = true; scope.destroy(); pickers.forEach(picker => picker.destroy()); pickers.clear();
      if (owners.get(root) === controller) owners.delete(root);
    },
  };
  owners.set(root, controller);
  return controller;
}
