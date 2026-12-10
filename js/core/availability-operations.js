import { copyAvailabilitySelection } from '../domain/calendar-availability-edit.mjs';
import { applyCalendarAvailabilityEdit, setAvailabilityEditingScope } from './state.js';
import { compileEditableAvailability } from "../domain/scheduling-context.mjs";
import { differentRecords } from "../domain/record-differences.mjs";
import { readScheduleState, readScheduleRevision, applyOpenAvailabilityPlan, publishAvailabilityDraft, applyAvailabilitySafety, applyAvailabilityOptimization, readPlanningPreview, setPlanningPreviewDraft, getSchedulingConfig, readServiceOwnerState } from './state.js';
import { validateSchedulingConfig, schedulingConfigFingerprint } from '../domain/scheduling-config.mjs';
import { minuteOf } from '../domain/calendar-primitives.mjs';
import { captureSchedulingContext, captureAvailabilitySelection, planCoachOpenAvailabilityChange, getCoachOptimizationInputs } from './scheduling-rules.js';
import { refreshLocalScheduleFacts } from './scheduling-transactions.js';

const fail = (reason, message) => ({ ok: false, reason, message });
export function changeCoachOpenAvailability(coachId, removals, additions, scope, options = {}) {
  const plan = planCoachOpenAvailabilityChange(coachId, removals, additions, scope, options);
  if (plan.error) return fail('invalid', plan.error);
  if (!plan.removed.length && !plan.added.length) return fail('empty', '该范围没有可修改的开放时段，单日特殊安排和锁定部分保持不变。');
  return applyOpenAvailabilityPlan(coachId, plan, scope, { ...options, restoration: plan.restoration, sourceRemovals: removals });
}
export const addCoachOpenAvailability = (coachId, additions, scope, options) => changeCoachOpenAvailability(coachId, [], additions, scope, options);
export const removeCoachOpenAvailability = (coachId, removals, scope, options) => changeCoachOpenAvailability(coachId, removals, [], scope, options);

export function prepareAvailabilityPublication(coachId) {
  if (refreshLocalScheduleFacts()) return fail('stale', '预约或排程规则已更新，已合并最新预约并保留编辑草稿，请检查后再次保存。');
  const context = captureSchedulingContext(coachId), snapshot = readScheduleState(), config = context.config;
  if (!config.enabled) return { ok: true, closedMinutes: 0 };
  const errors = validateSchedulingConfig(config);
  if (errors.length) return fail('config', errors.join(' '));
  const fingerprint = context.planning.generatedConfigFingerprints?.[coachId];
  if (fingerprint && fingerprint !== schedulingConfigFingerprint(config)) return fail('regenerate', '排程规则已更改，请先重新生成并检查草稿，再保存发布。已有安排尚未改变。');
  const changed = [...differentRecords(snapshot.slots, snapshot.publishedSlots), ...['locks', 'blocks'].flatMap(key => differentRecords(context.planning[key], snapshot.publishedScheduling[key]))];
  const globalConfigChanged = schedulingConfigFingerprint(config) !== schedulingConfigFingerprint(getSchedulingConfig(coachId, "published"));
  const affected = globalConfigChanged ? [...changed, ...context.slots] : changed;
  const dates = [...new Set(affected.filter(item => item.coachId === coachId && item.date >= context.today).map(item => item.date))];
  const { slots: safe, metadataSources, closedMinutes } = compileEditableAvailability(context, dates, coachId);
  return { ok: true, coachId, actorId: readServiceOwnerState().actorId, closedMinutes, safe, metadataSources, basis: readScheduleRevision() };
}
export function publishCoachAvailability(prepared) {
  if (!prepared?.ok) return prepared || fail('missing', '请重新检查草稿。');
  if (prepared.basis !== undefined && prepared.basis !== readScheduleRevision()) return fail('stale', '预约或排程规则已更新，已合并最新预约并保留编辑草稿，请检查后再次保存。');
  if (prepared.closedMinutes > 0) applyAvailabilitySafety(prepared.safe);
  return publishAvailabilityDraft();
}
export function applyCoachPlanningPreview(coachId, basis) {
  const preview = readPlanningPreview();
  if (!preview || preview.basis !== basis) return fail('stale', '开放安排或设置已变化，请重新生成方案。');
  if (preview.days.some(day => !day.excluded && (day.feasible === false || day.validationErrors?.length))) return fail('invalid', '');
  const days = preview.days.filter(day => !day.excluded && day.feasible !== false).map(day => ({ ...day }));
  if (!days.length) return fail('empty', '');
  const now = new Date();
  const inputs = getCoachOptimizationInputs(coachId, days.map(day => day.date), preview.config, now);
  for (const [index, day] of days.entries()) {
    const current = inputs[index];
    if ([...day.open, ...day.blocks.filter(block => !block.locked)].some(range => minuteOf(range.start) < current.notBefore)) return fail('started', '预览中的时段已经开始，请重新生成；当前安排保持不变。');
    day.notBefore = current.notBefore;
  }
  const result = applyAvailabilityOptimization(coachId, preview.config, days, preview.scope);
  if (result.ok) setPlanningPreviewDraft(null);
  return result;
}

// One capture/one named owner commit for a complete gesture, paste or deletion.
export function editCoachCalendarAvailability(coachId, command, { basis = readScheduleRevision(), preflight = false } = {}) {
  const context = captureSchedulingContext(coachId);
  const currentMinute = context.today ? context.now.getHours() * 60 + context.now.getMinutes() + (context.now.getSeconds() > 0 ? 1 : 0) : 0;
  return applyCalendarAvailabilityEdit(coachId, command, { today: context.today, currentMinute, locations: ["Any served rink", "Zoom", ...(context.profile.servedRinks || [])] }, basis, { preflight });
}
export function copyCoachAvailabilitySelection(coachId, selections) {
  const context = captureAvailabilitySelection(coachId, selections);
  return copyAvailabilitySelection(context.slots, coachId, selections, [...context.blocked, ...context.planning.blocks.filter(row => row.kind !== "open")]);
}

export function changeCoachAvailabilityScope(coachId, scope, { basis = readScheduleRevision(), contextOnly = false } = {}) {
  return setAvailabilityEditingScope(coachId, scope, basis, { contextOnly });
}
