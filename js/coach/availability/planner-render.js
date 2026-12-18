import { renderCalendarLayer } from './calendar-layer.js';
import { SettingsView, LunchFields, TravelRoutes } from './settings-view.js';
import { h, renderInto, unmountFrom } from '../../ui/react.js';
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
import { minuteOf } from "../../domain/calendar-primitives.mjs";
import { formatLocationShortLabel } from "../../ui/display.js";
export function renderLunchFields() {
  const root = coachElements.coachSchedulerConfig.querySelector('[data-lunch-fields]');
  const lunch = getSchedulingConfig().lunch;
  unmountFrom(root);
  renderInto(root, h(LunchFields, { lunch }));
  root.hidden = lunch.mode === "none";
  coachElements.coachSchedulerConfig.querySelector("[data-lunch-note]").hidden = lunch.mode !== "flexible";
}
// Explicit open/Undo/rest actions reset the native editor from the owner.
// Background projections use renderWorkTimetable and retain these exact controls.
export function resetSchedulingSettingsEditor() {
  if (!coachElements.coachSchedulerConfig) return;
  const config = getSchedulingConfig();
  const travelOpen = coachElements.coachSchedulerConfig.querySelector("[data-travel-details]")?.open;
  for (const child of coachElements.coachSchedulerConfig.querySelectorAll('[data-travel-routes], [data-lunch-fields]')) unmountFrom(child);
  unmountFrom(coachElements.coachSchedulerConfig);
  renderInto(coachElements.coachSchedulerConfig, h(SettingsView, { config, service: coachUsesService(), travelOpen }));
  renderLunchFields();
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
  renderInto(root, h(TravelRoutes, { rows }));
}
export function renderWorkTimetable() {
  syncPlanningScopeFields();
  const optimization = getOptimizationScope();
  coachElements.coachOptimizationDates.textContent = optimization.start === optimization.end ? optimization.start : `${optimization.start} — ${optimization.end}`;
  renderTravelRoutes();
  renderInto(coachElements.dropdownOpenSlots, h('div', { className: 'availability-week-list' }, availabilityWeekDays().map(day =>
    h('section', { key: day.key, className: 'availability-week-day', 'data-work-day': day.key, 'data-work-overview': '', 'aria-label': `${day.label} ${day.date}` },
      h('header', null, h('h5', null, day.label), h('span', null, day.date.slice(5).replace('-', '/'))),
      h('div', { className: 'availability-week-ranges' }, day.ranges.length ? day.ranges.map((range, index) =>
        h('button', { key: index, type: 'button', className: 'availability-range-card', 'data-rink': range.location,
          'data-planner-action': 'edit-work-range', 'data-work-range': index, style: { '--rink-color': getRinkColor(range.location) },
          'aria-label': `${day.label} ${range.start}–${range.end} ${formatLocationShortLabel(range.location)}，编辑开放时段` },
          h('strong', null, `${range.start}–${range.end}`), h('span', null, formatLocationShortLabel(range.location)), h('small', null, formatWorkDuration(range.start, range.end))))
        : h('p', { className: 'availability-week-empty' }, '暂无安排')),
      h('button', { type: 'button', className: 'text-button availability-day-add', 'data-planner-action': 'add-work-range', 'aria-label': `${day.label}添加时段` }, '＋')))));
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
  const renderedBlocks = [];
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
    const start = Math.max(displayStart, minuteOf(block.start)), end = Math.min(endLimit, minuteOf(block.end));
    const label = `${block.locked ? "锁定 · " : ""}${block.kind === "commute" ? `${formatLocationShortLabel(block.from || block.origin)} → ${formatLocationShortLabel(block.to || block.destination)} · ${minuteOf(block.end) - minuteOf(block.start)} 分钟` : block.kind === "open" ? formatLocationShortLabel(block.location) : block.title || "休息"}`;
    const time = `${block.start}–${block.end}${block.preview ? " · 草稿" : ""}`;
    renderedBlocks.push(h('button', { key: block.id, type: 'button', className: `planning-calendar-block planning-calendar-block--${block.kind}${block.locked ? ' is-locked' : ''}${block.preview ? ' is-planning-preview' : ''}`,
      ...(block.preview ? { 'data-preview-block': block.id } : { 'data-planning-block': block.id }),
      style: { gridColumn: String(offset + 2), gridRow: `${2 + start - displayStart} / span ${end - start}` },
      title: `${label} ${time}；${block.kind === 'commute' ? '点击调整通勤设置' : '在自动排程预览中调整'}` }, h('strong', null, label), h('span', null, time)));
    if (block.locked) calendar.querySelectorAll(`.calendar-cell[data-day-index="${offset}"]`).forEach((cell) => {
      if (Number(cell.dataset.minutes) < minuteOf(block.end) && Number(cell.dataset.minutes) + Number(cell.dataset.duration || 30) > minuteOf(block.start)) cell.classList.add("is-planning-locked");
    });
    if (firstCell) firstCell.dataset.planningBlock = block.id;
  }
  renderCalendarLayer(calendar, 'planning', renderedBlocks);
  const suggestions = snapshot.scheduling.suggestions.filter((item) => item.coachId === currentCoachId);
  coachElements.coachSchedulerSuggestionRow.hidden = !suggestions.length;
  coachElements.coachSchedulerSuggestions.textContent = suggestions.length
    ? suggestions.flatMap((item) => (item.issues || []).map((issue) => item.date + "：" + issue.message)).join(" ") + " 已发布安排保持不变，请预览后确认优化。"
    : "";

}
export {
  renderPlanningCalendarBlocks
};
