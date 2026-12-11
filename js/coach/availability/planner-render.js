import { renderedCalendarTimeRange } from '../../ui/calendar-time-range.mjs';
import { syncPlanningScopeFields } from './editing-range.js';
import { coachUsesService } from "../service-controller.js";
import { isPhysicalLocation } from "../../domain/schedule-connections.mjs";
import {
  readPlanningPreview,
  getSchedulingConfig,
  readScheduleState,
} from "../../core/state.js";
import { renderSchedulePreview } from "./planner-preview.js";
import { plannerTravelRows } from "./planner-travel.js";
import { getRinkColor } from "../calendar-colors.js";
import { availabilityWeekDays } from "./work-time-model.js";
import { getOptimizationScope, optimizationPreviewBasis } from "./planner-state.js";
import { coachElements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { escapeHtml, escapeAttribute } from "../../ui/safe-html.mjs";
import { minuteOf } from "../../domain/calendar-primitives.mjs";
import { formatLocationShortLabel } from "../../ui/display.js";
var e = escapeHtml;
var a = escapeAttribute;
var dayCheckboxes = (days, name) => `<span class="planner-days">${[..."一二三四五六日"].map((day, index) => `<label><input type="checkbox" data-field="${name}" value="${index}" ${days.includes(index) ? "checked" : ""}/>周${day}</label>`).join("")}</span>`;
var timeInput = (field, value, label) => `<label>${label}<input type="time" data-field="${field}" value="${a(value)}" step="60"/></label>`;
function lunchFields(lunch) {
  if (lunch.mode === "none") return "";
  const start = `<input type="time" step="60" data-lunch="start" value="${a(lunch.start)}"`, end = `<input type="time" step="60" data-lunch="end" value="${a(lunch.end)}"`;
  if (lunch.mode === "fixed") return `<label>开始时间${start}/></label><label>结束时间${end}/></label>`;
  return `<fieldset class="planner-lunch-range"><legend>可安排范围</legend><div>${start} aria-label="可安排范围开始时间"/><span aria-hidden="true">–</span>${end} aria-label="可安排范围结束时间"/></div></fieldset><label>休息时长<span class="planner-lunch-duration"><input type="number" min="1" step="1" data-lunch="duration" value="${a(lunch.duration)}" aria-label="休息时长（分钟）"/><span>分钟</span></span></label>`;
}
export function renderLunchFields() {
  const root = coachElements.coachSchedulerConfig.querySelector('[data-lunch-fields]');
  const lunch = getSchedulingConfig().lunch;
  root.innerHTML = lunchFields(lunch);
  root.hidden = lunch.mode === "none";
  coachElements.coachSchedulerConfig.querySelector("[data-lunch-note]").hidden = lunch.mode !== "flexible";
}
// Explicit open/Undo/rest actions reset the native editor from the owner.
// Background projections use renderWorkTimetable and retain these exact controls.
export function resetSchedulingSettingsEditor() {
  if (!coachElements.coachSchedulerConfig) return;
  const config = getSchedulingConfig();
  const travelOpen = coachElements.coachSchedulerConfig.querySelector("[data-travel-details]")?.open;
  coachElements.coachSchedulerConfig.innerHTML = `
    <section class="planner-section planner-commute-section"><h4>课间与通勤</h4><label class="planner-gap-setting">课间休息<span><input data-config="sameRinkGap" type="number" min="0" step="1" value="${config.sameRinkGap}" aria-label="课间休息（分钟）"/> 分钟</span></label><label class="planner-gap-setting">线上课前准备时间<span><input data-config="onlinePreparationMinutes" type="number" min="0" step="1" value="${a(config.onlinePreparationMinutes ?? 0)}" aria-label="线上课前准备时间（分钟）"/> 分钟</span></label><p class="coach-filter-note">Zoom 无通勤；课前准备与课间休息取较长值，通勤另计。</p>
    <details class="planner-travel-details" data-travel-details ${travelOpen ? 'open' : ''}><summary>查看／调整通勤时间</summary><div data-travel-routes></div></details><p class="coach-filter-note planner-travel-estimate-note">${coachUsesService() ? "地图未配置，请核对并填写通勤时间；已有手动设置保留。" : "通勤为演示估算，非地图结果；已含缓冲，请核对。"}</p></section>
    <section class="planner-section"><h4>午休与其他休息</h4><fieldset class="planner-lunch-modes"><legend>午休安排</legend><div class="planner-lunch-options">${[["none", "不预留午休"], ["flexible", "自动安排午休"], ["fixed", "固定午休时间"]].map(([mode, label]) => `<label><input type="radio" name="plannerLunchMode" data-lunch="mode" value="${mode}" ${config.lunch.mode === mode ? "checked" : ""}/><span>${label}</span></label>`).join("")}</div></fieldset><p class="coach-filter-note" data-lunch-note ${config.lunch.mode !== "flexible" ? "hidden" : ""}>午休需连续，通勤不计入午休。</p><div class="planner-lunch-fields" data-lunch-fields ${config.lunch.mode === "none" ? "hidden" : ""}>${lunchFields(config.lunch)}</div>
    <div>${config.rests.map((rest, index) => `<div class="planner-window" data-rest="${index}">${dayCheckboxes(rest.days, "days")}${timeInput("start", rest.start, "休息开始")}${timeInput("end", rest.end, "结束")}<button type="button" class="text-button" data-planner-action="remove-rest">移除</button></div>`).join("")}</div><button type="button" class="text-button planner-add-rest" data-planner-action="add-rest">＋添加其他休息</button></section>`;
  renderWorkTimetable();
}
function formatWorkDuration(start, end) {
  const duration = minuteOf(end) - minuteOf(start);
  if (!Number.isFinite(duration) || duration <= 0) return "";
  const hours = Math.floor(duration / 60), minutes = duration % 60;
  return `共 ${[hours ? `${hours} 小时` : "", minutes ? `${minutes} 分钟` : ""].filter(Boolean).join(" ")}`;
}
function renderTravelRoutes() {
  const root = coachElements.coachSchedulerConfig?.querySelector('[data-travel-routes]');
  if (!root) return;
  const config = getSchedulingConfig();
  const rows = plannerTravelRows(config);
  // Reconcile by direction. Keeping the actual matched node protects IME,
  // badInput, selection, autofill and blank values even without an input event.
  // A removed direction is discarded; a newly available one gets owner defaults.
  let body = root.querySelector('tbody');
  if (!rows.length) {
    if (body || !root.firstChild) root.innerHTML = '<p class="coach-filter-note">当前范围没有需要跨冰场通勤的路线。</p>';
    return;
  }
  if (!body) {
    root.innerHTML = '<table class="planner-travel-table"><thead><tr><th scope="col">路线</th><th scope="col">通勤时间（分钟）</th><th scope="col">来源</th><th scope="col"></th></tr></thead><tbody></tbody></table>';
    body = root.querySelector('tbody');
  }
  const remaining = new Set(body.children);
  let position = body.firstElementChild;
  for (const row of rows) {
    let node = [...remaining].find(node => node.dataset.from === row.from && node.dataset.to === row.to);
    if (!node) {
      const template = document.createElement('template');
      template.innerHTML = `<tr data-travel-direction data-from="${a(row.from)}" data-to="${a(row.to)}"><th scope="row">${e(formatLocationShortLabel(row.from))} → ${e(formatLocationShortLabel(row.to))}</th><td><input data-travel-minutes type="number" min="1" step="1" value="${a(row.minutes ?? '')}" placeholder="保留分时设置" aria-label="${a(formatLocationShortLabel(row.from))}到${a(formatLocationShortLabel(row.to))}的总通勤分钟数"/></td><td class="planner-travel-source">${row.adjusted ? row.minutes === null ? '已有分时调整' : '个人调整' : '系统预设'}</td><td>${row.adjusted ? '<button type="button" class="text-button" data-planner-action="reset-travel">恢复预设</button>' : ''}</td></tr>`;
      node = template.content.firstElementChild;
    }
    remaining.delete(node);
    if (node !== position) body.insertBefore(node, position);
    position = node.nextElementSibling;
  }
  for (const node of remaining) node.remove();
}
export function renderWorkTimetable() {
  syncPlanningScopeFields();
  const optimization = getOptimizationScope();
  coachElements.coachOptimizationDates.textContent = optimization.start === optimization.end ? optimization.start : `${optimization.start} — ${optimization.end}`;
  renderTravelRoutes();
  coachElements.dropdownOpenSlots.innerHTML = `<div class="availability-week-list">${availabilityWeekDays().map((day) => `<section class="availability-week-day" data-work-day="${a(day.key)}" data-work-overview aria-label="${a(day.label + ' ' + day.date)}">
    <header><h5>${e(day.label)}</h5><span>${e(day.date.slice(5).replace('-', '/'))}</span></header>
    <div class="availability-week-ranges">${day.ranges.length ? day.ranges.map((range, index) => `<button type="button" class="availability-range-card" data-rink="${a(range.location)}" data-planner-action="edit-work-range" data-work-range="${index}" style="--rink-color:${a(getRinkColor(range.location))}" aria-label="${a(day.label + ' ' + range.start + '–' + range.end + ' ' + formatLocationShortLabel(range.location) + '，编辑开放时段')}"><strong>${e(range.start)}–${e(range.end)}</strong><span>${e(formatLocationShortLabel(range.location))}</span><small>${e(formatWorkDuration(range.start, range.end))}</small></button>`).join('') : '<p class="availability-week-empty">暂无安排</p>'}</div>
    <button type="button" class="text-button availability-day-add" data-planner-action="add-work-range" aria-label="${a(day.label + '添加时段')}">＋</button>
  </section>`).join('')}</div>`;
  renderSchedulePreview();
}
function currentCalendarPreview() {
  const preview = readPlanningPreview();
  return preview && preview.basis === optimizationPreviewBasis() ? preview : null;
}
// The range calculator and overlay consume the same actually displayed preview.
export function planningCalendarRangeRows(snapshot = readScheduleState()) {
  const preview = currentCalendarPreview(), previewDates = new Set(preview?.days.filter((day) => day.feasible !== false && !day.excluded).map((day) => day.date) || []);
  return [...snapshot.scheduling.blocks.filter((item) => !previewDates.has(item.date) || preview.days.some((day) => day.date === item.date && minuteOf(item.start) < day.notBefore)), ...snapshot.scheduling.locks, ...(preview?.days.filter((day) => day.feasible !== false && !day.excluded).flatMap((day) => day.blocks.filter((block) => !block.locked).map((block) => ({ ...block, preview: true }))) || [])].filter(item => item.coachId === currentCoachId && (item.kind !== "commute" || isPhysicalLocation(item.origin || item.from) && isPhysicalLocation(item.destination || item.to)));

}
function renderPlanningCalendarBlocks() {
  const snapshot = readScheduleState();
  const calendar = coachElements.dragCalendar;
  calendar.querySelectorAll(".planning-calendar-block").forEach((block) => block.remove());
  calendar.querySelectorAll(".is-planning-locked").forEach((cell) => cell.classList.remove("is-planning-locked"));
  const week = coachElements.calendarWeekStart.value;
  const { start: displayStart } = renderedCalendarTimeRange(calendar);
  calendar.querySelectorAll('.calendar-cell[data-planning-block]').forEach((cell) => { delete cell.dataset.planningBlock; });
  const blocks = planningCalendarRangeRows(snapshot);
  for (const block of blocks) {
    const offset = Math.round((new Date(`${block.date}T12:00:00Z`) - new Date(`${week}T12:00:00Z`)) / 864e5);
    if (offset < 0 || offset > 6 || minuteOf(block.end) <= displayStart) continue;
    const firstCell = calendar.querySelector(`.calendar-cell[data-day-index="${offset}"][data-minutes="${Math.floor(minuteOf(block.start) / 30) * 30}"]`);
    const endLimit = Math.max(...[...calendar.querySelectorAll('.calendar-cell[data-day-index="0"]')].map((cell) => Number(cell.dataset.minutes) + Number(cell.dataset.duration || 30)));
    if (minuteOf(block.start) >= endLimit) continue;
    const node2 = document.createElement("button");
    node2.type = "button";
    node2.className = `planning-calendar-block planning-calendar-block--${block.kind}${block.locked ? " is-locked" : ""}`;
    if (block.preview) { node2.dataset.previewBlock = block.id; node2.classList.add('is-planning-preview'); }
    else node2.dataset.planningBlock = block.id;
    node2.style.gridColumn = String(offset + 2);
    const start = Math.max(displayStart, minuteOf(block.start)), end = Math.min(endLimit, minuteOf(block.end));
    node2.style.gridRow = `${2 + start - displayStart} / span ${end - start}`;
    const label = document.createElement("strong");
    label.textContent = `${block.locked ? "锁定 · " : ""}${block.kind === "commute" ? `${formatLocationShortLabel(block.from || block.origin)} → ${formatLocationShortLabel(block.to || block.destination)} · ${minuteOf(block.end) - minuteOf(block.start)} 分钟` : block.kind === "open" ? formatLocationShortLabel(block.location) : block.title || "休息"}`;
    const time = document.createElement("span");
    time.textContent = `${block.start}–${block.end}${block.preview ? " · 草稿" : ""}`;
    node2.append(label, time);
    node2.title = `${label.textContent} ${time.textContent}；${block.kind === "commute" ? "点击调整通勤设置" : "在自动排程预览中调整"}`;
    calendar.append(node2);
    if (block.locked) calendar.querySelectorAll(`.calendar-cell[data-day-index="${offset}"]`).forEach((cell) => {
      if (Number(cell.dataset.minutes) < minuteOf(block.end) && Number(cell.dataset.minutes) + Number(cell.dataset.duration || 30) > minuteOf(block.start)) cell.classList.add("is-planning-locked");
    });
    if (firstCell) firstCell.dataset.planningBlock = block.id;
  }
  const suggestions = snapshot.scheduling.suggestions.filter((item) => item.coachId === currentCoachId);
  coachElements.coachSchedulerSuggestionRow.hidden = !suggestions.length;
  coachElements.coachSchedulerSuggestions.textContent = suggestions.length
    ? suggestions.flatMap((item) => (item.issues || []).map((issue) => item.date + "：" + issue.message)).join(" ") + " 已发布安排保持不变，请预览后确认优化。"
    : "";

}
export {
  renderPlanningCalendarBlocks
};
