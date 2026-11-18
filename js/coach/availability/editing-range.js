import { coachElements } from '../../dom/coach-elements.js';
import { validateEditingRange } from './range-validation.js';
import { setFieldFeedback } from '../../ui/field-feedback.js';
import { getPlanningScope } from './planner-state.js';
import { createControlScope } from '../../ui/control-lifecycle.js';
import { createNonModalLayer } from '../../ui/non-modal-layer.js';
const owners = new WeakMap();
export function refreshEditingRange(valid = ![coachElements.coachPlannerFrom, coachElements.coachPlannerTo].some((input) => input.getAttribute('aria-invalid') === 'true')) {
  const scope = getPlanningScope();
  coachElements.coachEditingRangeSummary.textContent = `${scope.mode === 'weekly' ? '每周安排' : '指定日期'} · ${scope.start} — ${scope.end}`;
  coachElements.coachEditingRangeError.hidden = valid;
  coachElements.coachEditingRangeError.textContent = valid ? '' : '编辑范围有误，请打开「编辑范围」修正后再新增或编辑。';
  coachElements.coachEditingRangeTrigger.setAttribute('aria-invalid', String(!valid));
}
export function openEditingRange() { return owners.get(coachElements.coachBaseAvailabilitySettings)?.open(); }
export function validatePlanningRange() {
  const from = coachElements.coachPlannerFrom, to = coachElements.coachPlannerTo;
  const result = validateEditingRange({ start: from.value, end: to.value, badStart: from.validity.badInput, badEnd: to.validity.badInput });
  to.min = result.minimumEnd;
  setFieldFeedback(from, coachElements.coachPlannerFromError, result.startError);
  setFieldFeedback(to, coachElements.coachPlannerToError, result.endError);
  const valid = result.valid;
  refreshEditingRange(valid);
  return valid;
}

export function ensureEditingRange() {
  if (validatePlanningRange()) return true;
  openEditingRange();
  return false;
}

export function initializeEditingRange(datePickers) {
  const panel = coachElements.coachBaseAvailabilitySettings;
  const existing = owners.get(panel);
  if (existing) { if (datePickers) existing.setDatePickers(datePickers); return existing; }
  const trigger = coachElements.coachEditingRangeTrigger, root = trigger.parentElement;
  const scope = createControlScope();
  let children = datePickers, destroyed = false;
  const focusInitial = () => {
    const invalid = [coachElements.coachPlannerFrom, coachElements.coachPlannerTo].find(input => input.getAttribute('aria-invalid') === 'true');
    (invalid || coachElements.coachPlannerScope).focus();
  };
  const layer = createNonModalLayer({
    element: panel, anchors: [root], restoreFocusTo: trigger, restoreOnOutside: true,
    onOpen() {
      panel.hidden = false; trigger.setAttribute('aria-expanded', 'true');
      focusInitial();
    },
    onClose() {
      children?.close();
      panel.hidden = true; trigger.setAttribute('aria-expanded', 'false');
    },
  });
  const controller = {
    open() { if (!destroyed) { if (layer.isOpen) focusInitial(); else layer.open(); } },
    close(options) { layer.close(options); },
    setDatePickers(value) { if (destroyed) return; if (children && children !== value) children.destroy(); children = value; },
    destroy() {
      if (destroyed) return;
      destroyed = true; layer.destroy(); children?.destroy(); scope.destroy(); owners.delete(panel);
    },
  };
  scope.listen(trigger, 'click', () => layer.isOpen ? controller.close() : controller.open());
  scope.listen(coachElements.closeCoachEditingRange, 'click', () => controller.close());
  owners.set(panel, controller);
  return controller;
}
