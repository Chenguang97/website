import { coachElements as elements } from '../../dom/coach-elements.js';
import { validateEditingRange } from './range-validation.js';
import { setFieldFeedback } from '../../ui/field-feedback.js';
import { readCoachAvailabilityScopeForMode } from '../../core/state.js';
import { currentCoachId } from '../../core/config.js';
import { todayIso } from '../../core/utils-data.js';
import { getPlanningScope, getWeeklyPlanningScope } from './planner-state.js';
import { closePlannerDatePickers } from './planner-date-picker.js';

let projectedScope = null;
let finiteEndInput = null;
let weeklyInput = null;

export function readPlanningScopeInput() {
  return { mode: 'weekly', start: elements.coachPlannerFrom.value,
    end: elements.coachPlannerLongTerm.checked ? null : elements.coachPlannerTo.value };
}
function rememberWeeklyInput(scope) {
  weeklyInput = { signature: JSON.stringify(scope), start: elements.coachPlannerFrom.value,
    end: elements.coachPlannerTo.value, longTerm: elements.coachPlannerLongTerm.checked };
}
export function rememberPlanningEndInput() {
  finiteEndInput = elements.coachPlannerTo.value;
}

export function renderPlanningEndControls() {
  const weekly = getPlanningScope().mode === 'weekly';
  const open = elements.coachPlannerLongTerm.checked;
  elements.coachEditingRangeFields.hidden = !weekly;
  elements.coachPlannerFrom.disabled = !weekly;
  elements.coachPlannerFromTrigger.disabled = !weekly;
  elements.coachPlannerLongTerm.disabled = !weekly;
  elements.coachPlannerTo.disabled = !weekly || open;
  elements.coachPlannerToTrigger.disabled = !weekly || open;
  if (!weekly || open && !elements.coachPlannerToPopover.hidden) closePlannerDatePickers();
  if (!weekly) elements.coachPlannerRangeHint.hidden = true;
}
function projectWeeklyScope(scope, restoreInput = false) {
  elements.coachPlannerFrom.value = scope.start;
  elements.coachPlannerLongTerm.checked = scope.end === null;
  if (scope.end !== null) {
    elements.coachPlannerTo.value = scope.end;
    finiteEndInput = scope.end;
  } else elements.coachPlannerTo.value = finiteEndInput ?? '';
  // Only native, unapplied field text is remembered locally. The core reader
  // remains the sole source for applied mode/rule lifetime, including rebase.
  if (restoreInput && weeklyInput?.signature === JSON.stringify(scope)) {
    elements.coachPlannerFrom.value = weeklyInput.start;
    elements.coachPlannerTo.value = weeklyInput.end;
    elements.coachPlannerLongTerm.checked = weeklyInput.longTerm;
  }
}
export function renderArrangementMode() {
  const mode = getPlanningScope().mode;
  elements.coachArrangementWeekly.checked = mode === 'weekly';
  elements.coachArrangementFree.checked = mode === 'dates';
  renderPlanningEndControls();
}
export function syncPlanningScopeFields() {
  const scope = getPlanningScope();
  const signature = JSON.stringify(scope);
  if (signature !== projectedScope) {
    const previousMode = projectedScope && JSON.parse(projectedScope).mode;
    if (projectedScope && JSON.parse(projectedScope).mode === 'weekly' && scope.mode !== 'weekly') {
      rememberWeeklyInput(JSON.parse(projectedScope));
    }
    projectedScope = signature;
    if (scope.mode === 'weekly') projectWeeklyScope(scope, previousMode === 'dates');
    validatePlanningRange();
  }
  renderArrangementMode();
}

// Returns an explicit core command candidate, never mutates business state.
export function requestArrangementMode(mode) {
  const current = getPlanningScope();
  if (mode === current.mode) { renderArrangementMode(); return null; }
  if (current.mode === 'weekly') rememberWeeklyInput(current);
  if (mode === 'dates') return { mode: 'dates', start: todayIso(), end: todayIso() };
  if (mode !== 'weekly') return null;
  const restored = readCoachAvailabilityScopeForMode(currentCoachId, 'weekly');
  const knownWeeklyInput = weeklyInput && JSON.parse(weeklyInput.signature);
  // The fallback only selects a valid editor range. It never converts a day or
  // picks a template: the owner receives a metadata-only context operation.
  return restored.scope || knownWeeklyInput || getWeeklyPlanningScope();
}
export function completeArrangementModeChange() {
  syncPlanningScopeFields();
  validatePlanningRange();
}
export function validatePlanningRange() {
  const weekly = getPlanningScope().mode === 'weekly';
  const from = elements.coachPlannerFrom, to = elements.coachPlannerTo;
  const scope = readPlanningScopeInput();
  const result = weekly ? validateEditingRange({ start: scope.start, end: scope.end, openEnded: scope.end === null,
    badStart: from.validity.badInput, badEnd: to.validity.badInput }) : { valid: true, startError: '', endError: '', minimumEnd: '' };
  to.min = result.minimumEnd;
  setFieldFeedback(from, elements.coachPlannerFromError, result.startError);
  setFieldFeedback(to, elements.coachPlannerToError, result.endError);
  elements.coachEditingRangeError.hidden = result.valid;
  elements.coachEditingRangeError.textContent = result.valid ? '' : '请修正编辑范围中的日期后再新增或编辑。';
  return result.valid;
}
export function showPlanningScopeError(message) {
  elements.coachEditingRangeError.textContent = message;
  elements.coachEditingRangeError.hidden = false;
}
export function ensureEditingRange() {
  if (getPlanningScope().mode === 'dates') return true;
  const valid = validatePlanningRange();
  if (valid && JSON.stringify(readPlanningScopeInput()) === JSON.stringify(getPlanningScope())) return true;
  if (valid) showPlanningScopeError('编辑范围尚未应用，请检查日期后重试。');
  const invalid = [elements.coachPlannerFrom, elements.coachPlannerTo].find(input => input.getAttribute('aria-invalid') === 'true');
  (invalid || elements.coachPlannerFrom).focus();
  return false;
}
