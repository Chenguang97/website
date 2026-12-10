import { coachElements as elements } from '../../dom/coach-elements.js';
import { validateEditingRange } from './range-validation.js';
import { setFieldFeedback } from '../../ui/field-feedback.js';
import { readCoachAvailabilityScopeForMode, readAvailabilityChanges } from '../../core/state.js';
import { currentCoachId } from '../../core/config.js';
import { todayIso } from '../../core/utils-data.js';
import { getPlanningScope, getWeeklyPlanningScope } from './planner-state.js';
import { closePlannerDatePickers } from './planner-date-picker.js';

let projectedScope = null;
let finiteEndInput = null;
let weeklyInput = null;
let pendingMode = null;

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
export function pendingArrangementMode() { return pendingMode?.mode || null; }

export function renderPlanningEndControls() {
  const weekly = getPlanningScope().mode === 'weekly' || pendingMode?.kind === 'range';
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
  const mode = pendingMode?.kind === 'range' ? 'weekly' : getPlanningScope().mode;
  elements.coachArrangementWeekly.checked = mode === 'weekly';
  elements.coachArrangementFree.checked = mode === 'dates';
  const dirty = readAvailabilityChanges().dirty;
  elements.coachArrangementGuard.hidden = !pendingMode;
  elements.saveCoachArrangementDraft.hidden = !pendingMode || !dirty;
  elements.discardCoachArrangementDraft.hidden = !pendingMode || !dirty;
  elements.applyCoachArrangementMode.hidden = !pendingMode || dirty;
  elements.applyCoachArrangementMode.textContent = pendingMode?.kind === 'range' ? '应用每周范围' : '切换安排方式';
  elements.coachArrangementMessage.textContent = !pendingMode ? '' : dirty
    ? '请先保存或放弃未保存的开放时间更改，再切换安排方式。'
    : pendingMode.kind === 'range' ? '存在多个时期的每周规则，请明确生效日期后再应用。' : '更改已保存，可以继续切换安排方式。';
  renderPlanningEndControls();
}
export function syncPlanningScopeFields() {
  const scope = getPlanningScope();
  const signature = JSON.stringify(scope);
  if (signature !== projectedScope) {
    const previousMode = projectedScope && JSON.parse(projectedScope).mode;
    if (pendingMode?.kind === 'dirty' && pendingMode.mode === scope.mode) pendingMode = null;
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
  if (mode === current.mode && !pendingMode) { renderArrangementMode(); return null; }
  if (current.mode === 'weekly') rememberWeeklyInput(current);
  if (readAvailabilityChanges().dirty) {
    pendingMode = { kind: 'dirty', mode };
    renderArrangementMode();
    return null;
  }
  if (mode === 'dates') {
    // Dates metadata selects the mode, not a persistent restriction on future
    // free operations. Concrete targets go through the existing core dates path.
    return { mode: 'dates', start: todayIso(), end: todayIso() };
  }
  if (mode !== 'weekly') return null;
  if (pendingMode?.kind === 'range') return validatePlanningRange() ? readPlanningScopeInput() : null;
  const restored = readCoachAvailabilityScopeForMode(currentCoachId, 'weekly');
  if (restored.origin === 'ambiguous') {
    pendingMode = { kind: 'range', mode: 'weekly' };
    elements.coachPlannerFrom.value = '';
    elements.coachPlannerTo.value = '';
    elements.coachPlannerLongTerm.checked = false;
    renderArrangementMode();
    validatePlanningRange();
    elements.coachPlannerFrom.focus();
    return null;
  }
  const knownWeeklyInput = weeklyInput && JSON.parse(weeklyInput.signature);
  return restored.scope || knownWeeklyInput || getWeeklyPlanningScope();
}
export function cancelArrangementModeRequest() {
  pendingMode = null;
  renderArrangementMode();
  validatePlanningRange();
}
export function discardArrangementInput() {
  pendingMode = null;
  weeklyInput = null;
  projectedScope = null;
  syncPlanningScopeFields();
}
export function completeArrangementModeChange() {
  pendingMode = null;
  syncPlanningScopeFields();
  validatePlanningRange();
}
export function validatePlanningRange() {
  const weekly = getPlanningScope().mode === 'weekly' || pendingMode?.kind === 'range';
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
  if (pendingMode?.kind === 'range') {
    showPlanningScopeError('请明确每周范围并应用，或取消切换后再操作。');
    elements.coachPlannerFrom.focus();
    return false;
  }
  if (getPlanningScope().mode === 'dates') return true;
  const valid = validatePlanningRange();
  if (valid && JSON.stringify(readPlanningScopeInput()) === JSON.stringify(getPlanningScope())) return true;
  if (valid) showPlanningScopeError('编辑范围尚未应用，请检查日期后重试。');
  const invalid = [elements.coachPlannerFrom, elements.coachPlannerTo].find(input => input.getAttribute('aria-invalid') === 'true');
  (invalid || elements.coachPlannerFrom).focus();
  return false;
}
