import { readPlanningPreview } from "../../core/state.js";
import { coachElements } from "../../dom/coach-elements.js";
import { optimizationPreviewBasis } from "./planner-state.js";
import { escapeHtml as e, escapeAttribute as a } from "../../ui/safe-html.mjs";
import { formatLocationShortLabel } from "../../ui/display.js";

export function renderSchedulePreview() {
  const root = coachElements.coachSchedulePreview, preview = readPlanningPreview();
  root.hidden = !preview;
  if (!preview) { root.replaceChildren(); return; }
  const stale = preview.basis !== optimizationPreviewBasis();
  const unresolved = preview.days.filter((day) => day.feasible === false && !day.excluded);
  const invalid = preview.days.some((day) => day.validationErrors?.length);
  const editable = (day, range, index, kind) => `<div class="planner-preview-range" data-preview-date="${a(day.date)}" data-preview-kind="${kind}" data-preview-index="${index}">
    <label>开始<input type="time" step="60" data-preview-field="start" value="${a(range.start)}"/></label>
    <label>结束<input type="time" step="60" data-preview-field="end" value="${a(range.end)}"/></label>
    ${kind === "open" ? `<label>授课地点<select data-preview-field="location">${(day.input.config.locations || []).filter((place) => place.windows.length).map((place) => `<option value="${a(place.name)}" ${place.name === range.location ? "selected" : ""}>${e(formatLocationShortLabel(place.name))}</option>`).join("")}</select></label>` : `<span>${e(range.title || (range.source === "lunch" ? "午休" : "休息"))}</span>`}
  </div>`;
  root.innerHTML = `<h4>优化方案预览 · ${e(preview.scope.start)}—${e(preview.scope.end)}</h4>
    <p class="coach-filter-note">${stale ? "日历、范围或设置已变化，请重新生成方案。" : "仅修改选中日期，已有预约与每周基础安排保持不动。可调整下方未预约时段和休息，再应用并保存。"}</p>
    ${preview.days.some((day) => day.issues?.length) ? `<section class="planner-preview-issues"><h4>需要处理的日期</h4>${preview.days.filter((day) => day.issues?.length).map((day) => `<p><strong>${e(day.date)}</strong>：${day.issues.map((issue) => e(issue.message)).join(" ")}${day.excluded ? " 本次保留当天安排，问题仍未解决。" : day.choiceLabel ? ` 已选择：${e(day.choiceLabel)}` : ""}</p>`).join("")}</section>` : ""}
    ${preview.days.map((day) => `<section class="planner-preview-day" data-preview-date="${a(day.date)}"><div class="planner-timetable-day"><strong>${e(day.date)}</strong><span>${day.excluded ? "本次不更改" : day.feasible === false ? e((day.issues?.length ? day.issues.map(issue => issue.message) : day.reasons).join(" ")) : day.open.map((range) => `${e(range.start)}–${e(range.end)} · ${e(formatLocationShortLabel(range.location))}`).join("；") || "无新增开放时段"}</span></div>
      ${day.alternatives?.length ? `<div class="planner-preview-choices">${day.alternatives.map((option) => `<button type="button" class="ghost-button" data-lunch-choice="${a(option.id)}" ${stale ? "disabled" : ""}>${e(option.label)}${day.choice === option.id ? " ✓" : ""}</button>`).join("")}</div>` : ""}
      ${day.feasible === false ? `<button type="button" class="text-button" data-skip-preview-day ${stale ? "disabled" : ""}>本次保留当天安排</button>` : `<p class="coach-filter-note">${day.blocks.map((block) => `${e(block.start)}–${e(block.end)} · ${e(block.kind === "commute" ? `通勤 ${formatLocationShortLabel(block.from || block.origin)} → ${formatLocationShortLabel(block.to || block.destination)}` : block.title || "休息")}`).join("；")}</p><details><summary>手动调整当天方案</summary><fieldset class="planner-preview-fields" ${stale ? "disabled" : ""}>${day.open.map((range, index) => editable(day, range, index, "open")).join("")}${day.blocks.map((block, index) => block.kind === "rest" && !block.locked ? editable(day, block, index, "rest") : "").join("")}</fieldset></details>`}
      ${day.validationErrors?.length ? `<p class="form-message">${day.validationErrors.map(e).join(" ")}</p>` : ""}
    </section>`).join("")}
    <button type="button" class="primary-button" data-apply-schedule ${stale || invalid || unresolved.length || !preview.days.some((day) => day.feasible !== false && !day.excluded) ? "disabled" : ""}>应用方案</button>`;
}
