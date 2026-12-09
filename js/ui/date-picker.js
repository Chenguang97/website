import { createDatePickerTemplate } from './date-picker-template.js';
export { createDatePickerTemplate } from './date-picker-template.js';
import { createControlScope } from './control-lifecycle.js';
import { createNonModalLayer } from './non-modal-layer.js';
import { positionAnchoredLayer, positionViewportLayer } from './anchored-position.js';
import { createDatePickerModel } from './date-picker-model.js';
import { createDatePickerView } from './date-picker-view.js';
const owners = new WeakMap(), panels = new WeakMap();

// One calendar implementation. Recreating on a trigger replaces its old owner;
// retained references to a destroyed controller cannot reopen it.
export function createDatePicker({ trigger, popover, template = createDatePickerTemplate(popover.ownerDocument), idPrefix, anchor = trigger, getValue, onSelect, getMin, getMax, isValueCurrent, confirmSelection = false, fitViewport = false, onDraftChange = () => {}, onClose: notifyClose = () => {} }) {
  owners.get(trigger)?.destroy();
  panels.get(popover)?.destroy();
  const scope = createControlScope(), model = createDatePickerModel({ getValue, getMin, getMax, isValueCurrent, resetOnOpen: confirmSelection });
  const view = createDatePickerView({ popover, template, idPrefix,
    onMonthChange(value) { model.changeMonth(value); render(); },
    onYearChange(value) { model.changeYear(value); render(); },
  });
  if (confirmSelection) {
    const actions = popover.ownerDocument.createElement('div');
    actions.className = 'coach-date-confirm-actions';
    for (const [action, label] of [['cancel', '取消'], ['confirm', '确认']]) {
      const button = popover.ownerDocument.createElement('button');
      button.type = 'button'; button.className = 'ghost-button';
      button.dataset.dateAction = action; button.textContent = label;
      actions.append(button);
    }
    popover.append(actions);
  }
  const previousExpanded = trigger.getAttribute('aria-expanded'), previousLeft = popover.style.left, previousTop = popover.style.top;
  const sizingProperties = ['boxSizing', 'maxWidth', 'maxHeight', 'overflowY'];
  const previousSizing = Object.fromEntries(sizingProperties.map(name => [name, popover.style[name]]));
  let destroyed = false;
  const render = () => {
    const state = model.snapshot();
    view.render(state);
    const confirm = popover.querySelector('[data-date-action="confirm"]');
    if (confirm) confirm.disabled = !state.canConfirm;
  };
  const layer = createNonModalLayer({
    element: popover, anchors: [anchor], group: 'date-picker', restoreFocusTo: trigger, restoreOnOutside: true,
    onOpen() { popover.hidden = false; trigger.setAttribute('aria-expanded', 'true'); render(); },
    onClose(reason) {
      view.closeMenus(); popover.hidden = true; trigger.setAttribute('aria-expanded', 'false');
      if (!destroyed) notifyClose(reason);
    },
    position: () => fitViewport
      ? positionViewportLayer({ anchor, panel: popover })
      : positionAnchoredLayer({ anchor, panel: popover, strategy: 'absolute', fallbackParent: trigger.parentElement }),
  });
  function select(date) {
    if (!model.select(date)) return;
    if (confirmSelection) { render(); view.focus(date); onDraftChange(date); }
    else { onSelect(date); layer.close({ reason: 'confirm' }); }
  }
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
      const wasOpen = layer.isOpen;
      destroyed = true; layer.destroy(); scope.destroy(); view.destroy();
      if (previousExpanded === null) trigger.removeAttribute('aria-expanded'); else trigger.setAttribute('aria-expanded', previousExpanded);
      popover.style.left = previousLeft; popover.style.top = previousTop;
      if (fitViewport) for (const name of sizingProperties) popover.style[name] = previousSizing[name];
      if (owners.get(trigger) === controller) owners.delete(trigger);
      if (panels.get(popover) === controller) panels.delete(popover);
      // A close callback may mount the next owner; finish teardown first.
      if (wasOpen) notifyClose('destroy');
    },
  };
  scope.listen(trigger, 'click', () => layer.isOpen ? controller.close() : controller.open());
  scope.listen(popover, 'click', event => {
    const date = event.target.closest('[data-date]');
    if (date && !date.disabled) { select(date.dataset.date); return; }
    const button = event.target.closest('[data-date-action]');
    if (button?.dataset.dateAction === 'cancel') { controller.close({ reason: 'cancel' }); return; }
    if (button?.dataset.dateAction === 'confirm' && !button.disabled) {
      const selected = model.snapshot().selected;
      if (selected && model.select(selected)) { onSelect(selected); controller.close({ reason: 'confirm' }); }
      return;
    }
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
  owners.set(trigger, controller); panels.set(popover, controller);
  return controller;
}
