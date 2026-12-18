import { renderFeedbackText } from './feedback-view.js';
import { unmountFrom } from '../../ui/react.js';
import { disposeCalendarLayers } from './calendar-layer.js';
import { initializeArrangementTooltips } from './arrangement-tooltips.js';
import { reviewOptimizationInput } from "../../domain/scheduling-context.mjs";
import { coachUsesService, coachCanManage, refreshCoachService } from "../service-controller.js";
import { summarizeScheduleFailures } from "../../domain/schedule-connections.mjs";
import { readSchedulingSettings } from "./planner-input.js";
import {
  readPlanningPreview,
  setPlanningPreviewDraft,
  choosePlanningPreviewDay,
  editPlanningPreviewRange,
  getSchedulingConfig,
  setSchedulingConfig,
  readScheduleState,
  updateCalendarWorkHours,
} from "../../core/state.js";
import { createControlScope } from "../../ui/control-lifecycle.js";
import { resolveWorkTimeTarget } from "./work-time-model.js";
import { changeCoachAvailabilityScope, applyCoachPlanningPreview } from "../../core/availability-operations.js";
import { validatePlanningRange, requestArrangementMode, completeArrangementModeChange, readPlanningScopeInput, rememberPlanningEndInput, renderPlanningEndControls, syncPlanningScopeFields, showPlanningScopeError } from "./editing-range.js";
import { availabilityWeekDays } from "./work-time-model.js";
import { plannerTravelRows } from "./planner-travel.js";
import { setDirectionTravelMinutes } from '../../domain/travel-settings.mjs';
import { initializePlannerDatePickers } from "./planner-date-picker.js";
import { renderOpenAvailabilityBlocks } from "./open-block-render.js";
import { initializeWorkTimeEditor, openWorkTimeEditor } from "./work-time-editor.js";
import { coachElements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { todayIso } from "../../core/utils-data.js";
import { datesInRange } from "../../domain/calendar-primitives.mjs";
import { validateSchedulingConfig } from "../../domain/scheduling-config.mjs";
import { getCoachOptimizationInputs } from "../../core/scheduling-rules.js";
import { renderAvailabilityStatus, showFormMessage } from "./status.js";
import { renderAvailabilityData, renderCalendarRinkOptions } from "./render.js";
import { resetSchedulingSettingsEditor, renderWorkTimetable, renderPlanningCalendarBlocks, renderLunchFields } from "./planner-render.js";
import { initializeDefaultPlanningScope, getPlanningScope, getOptimizationScope, setOptimizationPreset, optimizationPreviewBasis } from "./planner-state.js";

let generation = 0;
const planningTurns = new Map();
let controller = null;
function renderPlannerProjections() {
  renderWorkTimetable();
  renderPlanningCalendarBlocks();
}
let preparationValidationFeedback = null;
function feedback(message, error = false) {
  if (preparationValidationFeedback?.message !== message) preparationValidationFeedback = null;
  renderFeedbackText(coachElements.coachSchedulerMessage, message);
  coachElements.coachSchedulerMessage.style.color = error ? "var(--red)" : "var(--brand-hover)";
}
function rememberSettings(event) {
  const result = setSchedulingConfig(currentCoachId, readSchedulingSettings());
  if (result?.ok === false) {
    const previous = preparationValidationFeedback && coachElements.coachSchedulerMessage.textContent === preparationValidationFeedback.message
      ? preparationValidationFeedback.previous : {
      message: coachElements.coachSchedulerMessage.textContent,
      color: coachElements.coachSchedulerMessage.style.color,
    };
    feedback(result.message, true);
    preparationValidationFeedback = { message: result.message, previous };
    return;
  }
  if (event?.target?.matches('[data-config="onlinePreparationMinutes"]') && preparationValidationFeedback) {
    const validation = preparationValidationFeedback;
    preparationValidationFeedback = null;
    if (coachElements.coachSchedulerMessage.textContent === validation.message) {
      renderFeedbackText(coachElements.coachSchedulerMessage, validation.previous.message);
      coachElements.coachSchedulerMessage.style.color = validation.previous.color;
    }
  }
  if (event?.target?.matches('[data-lunch="mode"]')) renderLunchFields();
  renderAvailabilityStatus();
  renderPlannerProjections();
}
function synchronizeScope({ adjustEnd = false } = {}) {
  if (getPlanningScope().mode !== 'weekly') return validatePlanningRange();
  if (!coachCanManage()) { showPlanningScopeError('申请待审核，目前仅可完善资料。'); return false; }
  const from = coachElements.coachPlannerFrom, to = coachElements.coachPlannerTo;
  if (adjustEnd && !coachElements.coachPlannerLongTerm.checked && datesInRange(from.value, from.value).length && datesInRange(to.value, to.value).length && from.value > to.value) {
    to.value = from.value;
    coachElements.coachPlannerRangeHint.textContent = "结束日期已同步调整为新的开始日期。";
    coachElements.coachPlannerRangeHint.hidden = false;
  }
  // Retain the last valid editing scope and its timetable while input is invalid.
  if (!validatePlanningRange()) return false;
  const candidate = readPlanningScopeInput();
  const result = changeCoachAvailabilityScope(currentCoachId, candidate);
  if (!result.ok) { showPlanningScopeError(result.message); return false; }
  syncPlanningScopeFields();
  renderAvailabilityStatus();
  if (result.changed) showFormMessage(result.message || '编辑范围已成为草稿，仍需保存发布。');
  renderCalendarRinkOptions();
  renderPlannerProjections();
  renderOpenAvailabilityBlocks();
  return true;
}
function openSchedulingSettings() {
  resetSchedulingSettingsEditor();
  coachElements.coachSchedulerPanel.open = true;
  coachElements.coachSchedulerPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}
function handleSchedulingSettingAction(event) {
  const button = event.target.closest("[data-planner-action]");
  if (!button) return;
  const action = button.dataset.plannerAction;
  if (["edit-work-range", "add-work-range", "delete-work-range"].includes(action)) {
    const dayNode = button.closest('[data-work-day]');
    const overviewDay = dayNode.hasAttribute('data-work-overview') ? availabilityWeekDays().find((day) => day.key === dayNode.dataset.workDay) : null;
    openWorkTimeEditor(resolveWorkTimeTarget(dayNode.dataset.workDay, button.dataset.workRange === undefined ? undefined : Number(button.dataset.workRange), null, overviewDay), action === "delete-work-range");
    return;
  }
  let config = readSchedulingSettings();
  if (action === "reset-travel") {
    const row = button.closest('[data-travel-direction]');
    config = setDirectionTravelMinutes(config, row.dataset.from, row.dataset.to);
  }
  if (action === "add-rest") config.rests.push({ days: [0, 1, 2, 3, 4], start: "15:00", end: "15:15" });
  if (action === "remove-rest") config.rests.splice(Number(button.closest("[data-rest]").dataset.rest), 1);
  setSchedulingConfig(currentCoachId, config);
  renderAvailabilityStatus();
  resetSchedulingSettingsEditor();
}
async function generateScheduleDraft() {
  if (!coachCanManage()) { feedback('申请待审核，目前仅可完善资料。', true); return; }
  const currentGeneration = ++generation;
  if (coachUsesService()) {
    coachElements.generateCoachSchedule.disabled = true;
    coachElements.generateCoachSchedule.setAttribute('aria-busy', 'true');
    feedback('正在刷新服务安排…');
    const refreshed = await refreshCoachService();
    if (currentGeneration !== generation) return;
    if (!refreshed.ok || refreshed.applied === false) {
      feedback(refreshed.message || '服务数据未能刷新，请重试。', true);
      coachElements.generateCoachSchedule.disabled = false;
      coachElements.generateCoachSchedule.removeAttribute('aria-busy');
      return;
    }
  }
  const config = { ...readSchedulingSettings(), enabled: true };
  const errors = validateSchedulingConfig(config);
  const scope2 = getOptimizationScope();
  const previewDates = datesInRange(scope2.start, scope2.end);
  if (!previewDates.length) errors.push("请选择有效的开始、结束日期。 ");
  if (scope2.start < todayIso()) errors.push("开始日期不能早于今天。");
  if (errors.length) {
    feedback(errors.join(" "), true);
    coachElements.generateCoachSchedule.disabled = false;
    coachElements.generateCoachSchedule.removeAttribute('aria-busy');
    return;
  }

  const button = coachElements.generateCoachSchedule;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  feedback("正在计算可执行的开放草稿…");
  try {
    const allDates = previewDates;
    const basis = optimizationPreviewBasis(), days = [];
    const inputs = getCoachOptimizationInputs(currentCoachId, allDates, config);
    for (let index = 0; index < allDates.length; index++) {
      const input = inputs[index], day = reviewOptimizationInput(input);
      days.push({ ...day, input, issues: day.issues || [], alternatives: day.alternatives || [] });
      if (index % 2 === 1) {
        await new Promise((resolve) => {
          const timer = setTimeout(() => { planningTurns.delete(timer); resolve(); }, 0);
          planningTurns.set(timer, resolve);
        });
        if (currentGeneration !== generation) return;
      }
    }
    if (basis !== optimizationPreviewBasis()) {
      feedback("优化范围或安排已变化，请重新生成方案。", true);
      return;
    }
    setPlanningPreviewDraft({ days, config, scope: scope2, basis });
    renderPlannerProjections();
    const failed = days.filter((day) => day.feasible === false);
    feedback(failed.length ? summarizeScheduleFailures(days) : `已生成 ${days.length} 个日期的方案，请预览和调整后应用，再保存更改。`, failed.length > 0);
  } catch (error) {
    feedback(`未能生成，请检查设置后重试。${error.message || ""}`, true);
  } finally {
    if (currentGeneration === generation) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}
function applySchedulePreview() {
  if (!coachCanManage() || !readPlanningPreview()) return;
  const result = applyCoachPlanningPreview(currentCoachId, optimizationPreviewBasis());
  if (!result.ok) {
    if (result.message) feedback(result.message, true);
    if (result.reason === "stale") renderPlannerProjections();
    return;
  }
  renderAvailabilityStatus();
  renderAvailabilityData();
  feedback("已应用方案，记得点击「保存更改」。已有预约保持不变。");
}
function handlePreviewAction(event) {
  if (event.target.closest("[data-apply-schedule]")) { applySchedulePreview(); return; }
  const button = event.target.closest("[data-lunch-choice], [data-skip-preview-day]");
  const preview = readPlanningPreview();
  if (!button || !preview || preview.basis !== optimizationPreviewBasis()) return;
  choosePlanningPreviewDay(button.closest("[data-preview-date]").dataset.previewDate, button.hasAttribute("data-skip-preview-day") ? "skip" : button.dataset.lunchChoice);
  renderPlannerProjections();
  const updated = readPlanningPreview(), summary = summarizeScheduleFailures(updated.days);
  feedback(summary || (updated.days.some(day => day.excluded) ? '已保留所选日期安排，问题仍未解决。其余可行日期可应用后再保存。' : '预览已更新，请检查后应用并保存。'), Boolean(summary));
}
function editPreviewRange(event) {
  const field = event.target.closest("[data-preview-field]"), preview = readPlanningPreview();
  if (!field || !preview || preview.basis !== optimizationPreviewBasis()) return;
  const row = field.closest("[data-preview-index]");
  editPlanningPreviewRange(row.dataset.previewDate, row.dataset.previewKind, Number(row.dataset.previewIndex), field.dataset.previewField, field.value);
  renderPlannerProjections();
}
function handlePlanningCalendarClick(event) {
  const snapshot = readScheduleState();
  const button = event.target.closest('.planning-calendar-block');
  if (!button) return;
  const preview = readPlanningPreview();
  const block = button.dataset.previewBlock ? preview?.days.flatMap((day) => day.blocks).find((item) => item.id === button.dataset.previewBlock) : snapshot.scheduling.blocks.find((item) => item.id === button.dataset.planningBlock);
  if (block?.kind === 'commute') {
    openSchedulingSettings();
    const details = coachElements.coachSchedulerConfig.querySelector('[data-travel-details]');
    details.open = true;
    const row = [...details.querySelectorAll('[data-travel-direction]')].find((item) => item.dataset.from === block.from && item.dataset.to === block.to);
    row?.querySelector('input').focus({ preventScroll: true });
    (row || details).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}
function initializeSchedulingPlanner() {
  if (controller) return controller;
  const scope = createControlScope();
  let destroyed = false;
  const modeTooltips = initializeArrangementTooltips(coachElements.coachArrangementWeekly.closest('[role="group"]'));
  if (modeTooltips) scope.add(() => modeTooltips.destroy());
  const datePickerController = initializePlannerDatePickers();
  updateCalendarWorkHours(currentCoachId);
  renderAvailabilityStatus();
  const editorController = initializeWorkTimeEditor();
  scope.listen(coachElements.coachSchedulePreview, "click", handlePreviewAction);
  scope.listen(coachElements.coachSchedulePreview, "change", editPreviewRange);
  for (const input of document.querySelectorAll("[data-optimize-scope]")) scope.listen(input, "change", () => {
    if (!input.checked) return;
    setOptimizationPreset(input.dataset.optimizeScope);
    feedback("优化范围已切换，请重新生成方案。");
    renderPlannerProjections();
  });
  initializeDefaultPlanningScope(coachElements.calendarWeekStart.value);
  syncPlanningScopeFields();
  if (!coachElements.coachSchedulerConfig.firstElementChild) resetSchedulingSettingsEditor();
  scope.listen(coachElements.openCoachScheduler, "click", openSchedulingSettings);
  scope.listen(coachElements.reviewCoachScheduleSuggestions, "click", () => {
    setOptimizationPreset("week");
    document.querySelector('[data-optimize-scope="week"]').checked = true;
    openSchedulingSettings();
    feedback("已选本周。受影响日期的问题显示在日历上方，生成预览后再决定是否调整；已发布安排保持不变。");
  });
  scope.listen(coachElements.coachSchedulerConfig, "input", rememberSettings);
  scope.listen(coachElements.coachSchedulerConfig, "change", rememberSettings);
  scope.listen(coachElements.coachSchedulerConfig, "click", handleSchedulingSettingAction);
  scope.listen(coachElements.dropdownOpenSlots, "click", handleSchedulingSettingAction);
  for (const field of [coachElements.coachPlannerFrom, coachElements.coachPlannerTo]) scope.listen(field, "input", () => {
    coachElements.coachPlannerRangeHint.hidden = true;
    if (field === coachElements.coachPlannerTo) rememberPlanningEndInput();
    validatePlanningRange();
  });
  for (const field of [coachElements.coachPlannerLongTerm, coachElements.coachPlannerFrom, coachElements.coachPlannerTo ]) scope.listen(field, "change", () => {
    coachElements.coachPlannerRangeHint.hidden = true;
    if (field === coachElements.coachPlannerTo || (field === coachElements.coachPlannerLongTerm && field.checked)) rememberPlanningEndInput();
    if (field === coachElements.coachPlannerLongTerm) {
      datePickerController.close();
      renderPlanningEndControls();
    }
    synchronizeScope({ adjustEnd: field === coachElements.coachPlannerFrom });
  });
  const switchArrangementMode = mode => {
    if (!coachCanManage()) { syncPlanningScopeFields(); showPlanningScopeError('申请待审核，目前仅可完善资料。'); return; }
    const candidate = requestArrangementMode(mode);
    if (!candidate) return;
    const result = changeCoachAvailabilityScope(currentCoachId, candidate, { contextOnly: true });
    // A rejected switch keeps the applied mode: restore the radio before paint.
    if (!result.ok) { syncPlanningScopeFields(); showPlanningScopeError(result.message || '安排方式未能切换，请重试。'); return; }
    completeArrangementModeChange();
    scheduleArrangementRender();
  };
  // The owner switch and radio/field sync stay synchronous (rejections restore
  // the radio before paint). The heavy calendar render waits until the
  // selected dot has been painted, and rapid clicks coalesce into one render
  // of the then-current owner mode, so no stale frame can redraw an old mode.
  let arrangementFrame = 0, arrangementTimer = 0;
  const renderArrangementChange = () => {
    arrangementFrame = 0; arrangementTimer = 0;
    renderAvailabilityStatus();
    renderAvailabilityData();
  };
  const scheduleArrangementRender = () => {
    if (arrangementFrame || arrangementTimer) return;
    arrangementFrame = requestAnimationFrame(() => {
      arrangementFrame = 0;
      arrangementTimer = setTimeout(renderArrangementChange, 0);
    });
  };
  scope.add(() => {
    cancelAnimationFrame(arrangementFrame); clearTimeout(arrangementTimer);
    arrangementFrame = 0; arrangementTimer = 0;
  });
  for (const radio of [coachElements.coachArrangementWeekly, coachElements.coachArrangementFree]) {
    scope.listen(radio, 'change', () => { if (radio.checked) switchArrangementMode(radio.value); });
  }
  scope.listen(coachElements.generateCoachSchedule, "click", generateScheduleDraft);
  scope.listen(coachElements.dragCalendar, "click", handlePlanningCalendarClick);
  controller = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      generation++;
      for (const [timer, resolve] of planningTurns) { clearTimeout(timer); resolve(); }
      planningTurns.clear();
      preparationValidationFeedback = null;
      coachElements.generateCoachSchedule.disabled = false;
      coachElements.generateCoachSchedule.removeAttribute('aria-busy');
      scope.destroy();
      datePickerController.destroy();
      editorController.destroy();
      // Controller disposal only detaches subscriptions. Settings roots are
      // document-owned native editors: unmounting here loses IME/badInput and
      // unsubmitted values before a rebind. Explicit reset replaces them; the
      // React root registry is weak and releases detached page containers.
      for (const root of [coachElements.coachSchedulePreview, coachElements.dropdownOpenSlots, coachElements.calendarRinkOptions, coachElements.scheduleLegend, coachElements.calendarLocationType, coachElements.blockDialogStart, coachElements.blockDialogEnd, coachElements.coachOpenSelectionStatus, coachElements.coachOpenOperationMessage, coachElements.availabilitySaveMessage, coachElements.coachSchedulerMessage]) unmountFrom(root);
      disposeCalendarLayers();
      controller = null;
    },
  };
  return controller;
}
export {
  generateScheduleDraft,
  handlePlanningCalendarClick,
  handleSchedulingSettingAction,
  initializeSchedulingPlanner,
  openSchedulingSettings
};
