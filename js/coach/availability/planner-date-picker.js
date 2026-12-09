import { createControlScope } from '../../ui/control-lifecycle.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { createDatePicker } from '../../ui/date-picker.js';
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
    const picker = createDatePicker({
      trigger: elements[`coachPlanner${suffix}Trigger`], popover: elements[`coachPlanner${suffix}Popover`],
      anchor: input.parentElement, idPrefix: `coachPlanner${suffix}`,
      fitViewport: true,
      getValue: () => input.value,
      getMin: () => suffix === 'To' && datesInRange(elements.coachPlannerFrom.value, elements.coachPlannerFrom.value).length ? elements.coachPlannerFrom.value : todayIso(),
      onSelect: (date) => {
        if (input.disabled) return;
        input.value = date;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    pickers.set(suffix, picker);
    // Disabled native controls must also reject synthetic or residual activation.
    scope.listen(input.parentElement, 'click', event => {
      if (!input.disabled) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }, true);
    // Opening from the text field must leave typing available.
    scope.listen(input, 'click', () => { if (!input.disabled) picker.open({ focusCalendar: false }); });
    scope.listen(input, 'keydown', (event) => {
      if (input.disabled) return;
      if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); picker.open(); }
    });
  }
  const controller = {
    open(suffix, options) { if (!elements[`coachPlanner${suffix}`]?.disabled) pickers.get(suffix)?.open(options); },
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

export function closePlannerDatePickers() {
  owners.get(elements.coachPlannerFrom.ownerDocument)?.close();
}
