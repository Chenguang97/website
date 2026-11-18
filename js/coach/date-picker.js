import { createControlScope } from '../ui/control-lifecycle.js';
import { createNonModalLayer } from '../ui/non-modal-layer.js';
import { positionAnchoredLayer } from '../ui/anchored-position.js';
import { createDatePickerModel } from '../ui/date-picker-model.js';
import { createDatePickerView } from '../ui/date-picker-view.js';
const owners = new WeakMap(), panels = new WeakMap();

// One calendar implementation. Recreating on a trigger replaces its old owner;
// retained references to a destroyed controller cannot reopen it.
export function createCoachDatePicker({ trigger, popover, template, idPrefix, anchor = trigger, getValue, onSelect, getMin, getMax, isValueCurrent }) {
  owners.get(trigger)?.destroy();
  panels.get(popover)?.destroy();
  const scope = createControlScope(), model = createDatePickerModel({ getValue, getMin, getMax, isValueCurrent });
  const view = createDatePickerView({ popover, template, idPrefix });
  const previousExpanded = trigger.getAttribute('aria-expanded'), previousLeft = popover.style.left, previousTop = popover.style.top;
  let destroyed = false;
  const render = () => view.render(model.snapshot());
  const layer = createNonModalLayer({
    element: popover, anchors: [anchor], group: 'coach-date-picker', restoreFocusTo: trigger, restoreOnOutside: true,
    onOpen() { popover.hidden = false; trigger.setAttribute('aria-expanded', 'true'); render(); },
    onClose() { popover.hidden = true; trigger.setAttribute('aria-expanded', 'false'); },
    position: () => positionAnchoredLayer({ anchor, panel: popover, strategy: 'absolute', fallbackParent: trigger.parentElement }),
  });
  function select(date) { if (model.select(date)) { onSelect(date); layer.close(); } }
  const controller = {
    get isOpen() { return layer.isOpen; },
    open({ focusCalendar = true } = {}) {
      if (destroyed) return;
      // Reopening synchronizes current external value, without creating a second layer.
      model.open();
      if (!layer.open()) render();
      if (focusCalendar) view.focus(model.active);
    },
    close(options) { layer.close(options); },
    destroy() {
      if (destroyed) return;
      destroyed = true; layer.destroy(); scope.destroy(); view.destroy();
      if (previousExpanded === null) trigger.removeAttribute('aria-expanded'); else trigger.setAttribute('aria-expanded', previousExpanded);
      popover.style.left = previousLeft; popover.style.top = previousTop;
      if (owners.get(trigger) === controller) owners.delete(trigger);
      if (panels.get(popover) === controller) panels.delete(popover);
    },
  };
  scope.listen(trigger, 'click', () => layer.isOpen ? controller.close() : controller.open());
  scope.listen(popover, 'click', event => {
    const date = event.target.closest('[data-date]');
    if (date && !date.disabled) { select(date.dataset.date); return; }
    const button = event.target.closest('[data-date-action]');
    if (button && !button.disabled && ['previous-month', 'next-month'].includes(button.dataset.dateAction)) {
      model.shiftView(button.dataset.dateAction === 'previous-month' ? -1 : 1); render();
    }
  });
  scope.listen(view.grid, 'keydown', event => {
    const button = event.target.closest('[data-date]');
    if (!button || button.disabled) return;
    if (model.moveKey(event.key, button.dataset.date)) { event.preventDefault(); render(); view.focus(model.active); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(button.dataset.date); }
  });
  scope.listen(view.month, 'change', () => { model.changeMonth(Number(view.month.value)); render(); });
  scope.listen(view.year, 'change', () => { model.changeYear(Number(view.year.value)); render(); });
  owners.set(trigger, controller); panels.set(popover, controller);
  return controller;
}
