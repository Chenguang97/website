import { coachElements as elements } from '../../dom/coach-elements.js';
import { validateEditingRange } from './range-validation.js';
import { setFieldFeedback } from '../../ui/field-feedback.js';
import { readCoachAvailabilityScope, readCoachAvailabilityScopeForMode, readAvailabilityChanges } from '../../core/state.js';
import { currentCoachId } from '../../core/config.js';
import { getPlanningScope } from './planner-state.js';
import { closePlannerDatePickers } from './planner-date-picker.js';

let projectedScope = null;
let finiteEndInput = null;
let requestingWeeklyRange = false;

export function hasLegacyDatesScope() {
  return readCoachAvailabilityScope(currentCoachId)?.mode === 'dates';
}

export function readPlanningScopeInput() {
  return {
    mode: 'weekly', start: elements.coachPlannerFrom.value,
    end: elements.coachPlannerLongTerm.checked ? null : elements.coachPlannerTo.value,
  };
}

export function renderPlanningEndControls() {
  const blocked = hasLegacyDatesScope() && !requestingWeeklyRange;
  const open = elements.coachPlannerLongTerm.checked;
  elements.coachPlannerFrom.disabled = blocked;
  elements.coachPlannerFromTrigger.disabled = blocked;
  elements.coachPlannerLongTerm.disabled = blocked;
  elements.coachPlannerTo.disabled = blocked || open;
  elements.coachPlannerToTrigger.disabled = blocked || open;
  if (blocked || (open && !elements.coachPlannerToPopover.hidden)) closePlannerDatePickers();
}

export function rememberPlanningEndInput() {
  finiteEndInput = elements.coachPlannerTo.value;
}

function projectScope(scope, { rememberFinite = true } = {}) {
  elements.coachPlannerFrom.value = scope.start;
  elements.coachPlannerLongTerm.checked = scope.end === null;
  if (scope.end !== null) {
    elements.coachPlannerTo.value = scope.end;
    if (rememberFinite) finiteEndInput = scope.end;
  } else elements.coachPlannerTo.value = finiteEndInput ?? '';
  renderPlanningEndControls();
}

// A legacy owner's dates remain authoritative for Save. The weekly projection
// is read-only until the user explicitly enters weekly after Save or Discard.
function renderLegacyDatesControls() {
  const legacy = readCoachAvailabilityScope(currentCoachId);
  const active = legacy?.mode === 'dates';
  const dirty = readAvailabilityChanges().dirty;
  elements.coachLegacyDates.hidden = !active;
  elements.saveCoachLegacyDates.hidden = !active || !dirty;
  elements.discardCoachLegacyDates.hidden = !active || !dirty;
  elements.enterCoachWeekly.disabled = active && dirty;
  elements.enterCoachWeekly.textContent = requestingWeeklyRange ? '应用每周范围' : '进入每周安排';
  elements.coachLegacyDatesMessage.textContent = !active ? '' : `保留的指定日期安排：${legacy.start} — ${legacy.end}。${dirty ? '请先按原义保存，或放弃未保存的开放时间修改，再进入每周安排。' : '原安排和日期例外保持不变；进入每周安排后才可新增或编辑。'}`;
}

export function syncPlanningScopeFields() {
  const scope = getPlanningScope();
  const signature = JSON.stringify([readCoachAvailabilityScope(currentCoachId), scope]);
  if (signature !== projectedScope) {
    projectedScope = signature;
    requestingWeeklyRange = false;
    projectScope(scope, { rememberFinite: Boolean(readCoachAvailabilityScopeForMode(currentCoachId, 'weekly').scope) });
    validatePlanningRange();
  }
  renderLegacyDatesControls();
  renderPlanningEndControls();
}

// Ambiguous templates require an explicit range, never an inferred cutoff.
export function prepareWeeklyEntry() {
  if (!hasLegacyDatesScope() || readAvailabilityChanges().dirty) return false;
  const restored = readCoachAvailabilityScopeForMode(currentCoachId, 'weekly');
  if (restored.origin === 'ambiguous' && !requestingWeeklyRange) {
    requestingWeeklyRange = true;
    elements.coachPlannerFrom.value = '';
    elements.coachPlannerTo.value = '';
    elements.coachPlannerLongTerm.checked = false;
    renderLegacyDatesControls();
    renderPlanningEndControls();
    showPlanningScopeError('存在多个时期的每周规则，请明确开始日期和结束方式后再应用。');
    elements.coachPlannerFrom.focus();
    return false;
  }
  return validatePlanningRange();
}

export function validatePlanningRange() {
  const from = elements.coachPlannerFrom, to = elements.coachPlannerTo;
  const scope = readPlanningScopeInput();
  const result = validateEditingRange({ start: scope.start, end: scope.end, openEnded: scope.end === null, badStart: from.validity.badInput, badEnd: to.validity.badInput });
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

export function ensureEditingRange({ allowLegacySave = false } = {}) {
  if (hasLegacyDatesScope()) {
    if (allowLegacySave) return true;
    showPlanningScopeError('请先处理保留的指定日期安排，再进入每周安排。');
    (elements.enterCoachWeekly.disabled ? elements.saveCoachLegacyDates : elements.enterCoachWeekly).focus();
    return false;
  }
  const valid = validatePlanningRange();
  if (valid && JSON.stringify(readPlanningScopeInput()) === JSON.stringify(getPlanningScope())) return true;
  if (valid) showPlanningScopeError('编辑范围尚未应用，请检查日期后重试。');
  const invalid = [elements.coachPlannerFrom, elements.coachPlannerTo].find(input => input.getAttribute('aria-invalid') === 'true');
  (invalid || elements.coachPlannerFrom).focus();
  return false;
}
