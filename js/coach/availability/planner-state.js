import { readScheduleState, readCoachAvailabilityScopeForMode, setPlanningPreviewDraft } from "../../core/state.js";
import { todayIso, addDaysIso, startOfWeekIso } from "../../core/utils-data.js";
import { currentCoachId } from "../../core/config.js";
let defaultScope = null;
// Only the legacy empty-editor fallback is local. Effective scopes belong to core.
export function initializeDefaultPlanningScope(start) {
  if (!defaultScope) defaultScope = Object.freeze({ mode: 'weekly', start, end: addDaysIso(start, 6) });
}
export function getPlanningScope() {
  return readCoachAvailabilityScopeForMode(currentCoachId, 'weekly').scope || defaultScope || Object.freeze({ mode: 'weekly', start: startOfWeekIso(todayIso()), end: addDaysIso(startOfWeekIso(todayIso()), 6) });
}

let optimizationPreset = "today";
let optimizationRevision = 0;
export function setOptimizationPreset(value) {
  if (!["today", "tomorrow", "week"].includes(value) || value === optimizationPreset) return;
  optimizationPreset = value;
  optimizationRevision++;
  setPlanningPreviewDraft(null);
}
export function getOptimizationScope() {
  const today = todayIso();
  return { mode: "dates", start: optimizationPreset === "tomorrow" ? addDaysIso(today, 1) : today, end: optimizationPreset === "week" ? addDaysIso(startOfWeekIso(today), 6) : optimizationPreset === "tomorrow" ? addDaysIso(today, 1) : today, preset: optimizationPreset };
}

export function optimizationPreviewBasis() {
  const snapshot = readScheduleState();
  const scheduling = { ...snapshot.scheduling, configs: Object.fromEntries(Object.entries(snapshot.scheduling.configs).map(([coachId, config]) => {
    const rules = { ...config };
    if (Number(rules.onlinePreparationMinutes ?? 0) === 0) delete rules.onlinePreparationMinutes;
    return [coachId, rules];
  })) };
  return JSON.stringify({ slots: snapshot.slots, scheduling, blocked: snapshot.blockedExceptions, scope: getOptimizationScope(), optimizationRevision });
}
