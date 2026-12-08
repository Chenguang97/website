import { coaches, rinks } from "../core/config.js";
import { readServiceContext } from "../core/config.js";
import { studentProjection } from "./service-data.js";
import { getBookingLessonOptions } from "../core/bookings.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { escapeAttribute, escapeHtml } from "../ui/safe-html.mjs";

const choices = { studentCoachFilter: coaches.map((coach) => coach.id), studentRinkFilter: [...rinks, "Zoom"] };
const checkedValues = Object.fromEntries(Object.entries(choices).map(([name, values]) => [name, new Set(["all", ...values])]));
let applied = null;
let duration = null;

// Selection is owned here. Entries inject this operation rather than writing
// checkbox state and asking the renderer to read it back.
export function selectStudentCoach(coachId) {
  if (!choices.studentCoachFilter.includes(coachId)) return;
  checkedValues.studentCoachFilter = new Set([coachId]);
  renderFilterCheckboxes("studentCoachFilter");
  renderFilterInputSummaries();
}

export function getStudentFilterInputs(name) {
  const checked = checkedValues[name];
  return new Set(!checked.size || checked.has("all") ? choices[name] : choices[name].filter((value) => checked.has(value)));
}
function renderFilterCheckboxes(name) {
  document.querySelectorAll(`input[name="${name}"]`).forEach((input) => { input.checked = checkedValues[name].has(input.value); });
}
function copyFilters(filters) {
  return { coaches: new Set(filters.coaches), rinks: new Set(filters.rinks), duration: filters.duration };
}
export function readDraftStudentFilters() {
  return { coaches: getStudentFilterInputs("studentCoachFilter"), rinks: getStudentFilterInputs("studentRinkFilter"), duration };
}
export function readAppliedStudentFilters() {
  return applied && copyFilters(applied);
}
export function selectStudentLessonDuration(value) {
  duration = value === "all" ? null : Number(value);
}
// Booking dialogs intentionally use the current duration selection.
export function getSelectedStudentLessonDuration() { return duration; }

export function readStudentLessonDurations(selectedCoaches) {
  const durations = [...selectedCoaches]
    .flatMap((coachId) => (readServiceContext().service ? studentProjection()?.data.coachProfiles?.[coachId]?.lessonOptions || [] : getBookingLessonOptions(coachId)).map((lesson) => Number(lesson.duration)))
    .filter((value) => Number.isFinite(value) && value > 0);
  return [...new Set(durations)].sort((a, b) => a - b);
}

// Explicit interaction transition. Normalization never depends on DOM options.
export function applyStudentFilters() {
  const draft = readDraftStudentFilters();
  const durations = readStudentLessonDurations(draft.coaches);
  duration = durations.includes(duration) ? duration : null;
  applied = { ...draft, duration };
  return { filters: copyFilters(applied), durations };
}

export function renderStudentFilterControls() {
  if (elements.studentCoachFilterGroup) {
    elements.studentCoachFilterGroup.innerHTML = [
      `<label><input type="checkbox" name="studentCoachFilter" value="all" checked /> 全部教练</label>`,
      ...coaches.map((coach) => `<label><input type="checkbox" name="studentCoachFilter" value="${escapeAttribute(coach.id)}" checked /> ${escapeHtml(coach.name)}</label>`),
    ].join("");
  }

  if (elements.studentRinkFilterGroup) {
    elements.studentRinkFilterGroup.innerHTML = [
      `<label><input type="checkbox" name="studentRinkFilter" value="all" checked /> 全部冰场</label>`,
      ...rinks.map((rink) => `<label><input type="checkbox" name="studentRinkFilter" value="${escapeAttribute(rink)}" checked /> ${escapeHtml(rink)}</label>`),
      `<label><input type="checkbox" name="studentRinkFilter" value="Zoom" checked /> Zoom</label>`,
    ].join("");
  }
  for (const name of Object.keys(choices)) renderFilterCheckboxes(name);
  renderFilterInputSummaries();
}

export function renderStudentLessonDurationFilter({ filters, durations }) {
  if (!elements.studentLessonDurationFilter) return;
  elements.studentLessonDurationFilter.innerHTML = [
    `<option value="all">全部时长</option>`,
    ...durations.map((duration) => `<option value="${duration}">${duration} 分钟</option>`),
  ].join("");
  elements.studentLessonDurationFilter.value = filters.duration === null ? "all" : String(filters.duration);
}

function renderFilterInputSummaries() {
  updateStudentFilterSummary("studentCoachFilter", elements.studentCoachFilterSummary, "位教练");
  updateStudentFilterSummary("studentRinkFilter", elements.studentRinkFilterSummary, "个冰场");
  renderStudentFilterChips();
  if (elements.studentCoachSearch) elements.studentCoachSearch.placeholder = getStudentFilterInputs('studentCoachFilter').size === choices.studentCoachFilter.length ? '全部教练' : `已选 ${getStudentFilterInputs('studentCoachFilter').size} 位教练`;
  if (elements.studentRinkSearch) elements.studentRinkSearch.placeholder = getStudentFilterInputs('studentRinkFilter').size === choices.studentRinkFilter.length ? '全部冰场 / Zoom' : `已选 ${getStudentFilterInputs('studentRinkFilter').size} 个地点`;

}

function updateStudentFilterSummary(name, summaryElement, unit) {
  if (!summaryElement) return;
  const selectedCount = getStudentFilterInputs(name).size;
  summaryElement.textContent = `已选 ${selectedCount} ${unit}`;
}

function renderStudentFilterChips() {
  renderStudentFilterChipGroup("studentCoachFilter", elements.studentCoachChips, coaches.length, "全部教练");
  renderStudentFilterChipGroup("studentRinkFilter", elements.studentRinkChips, rinks.length + 1, "全部冰场");
}

function renderStudentFilterChipGroup(name, container, totalCount, allLabel) {
  if (!container) return;
  const values = [...getStudentFilterInputs(name)];
  const isAll = values.length === totalCount;
  const chips = isAll
    ? `<span class="student-filter-chip is-all">${allLabel}</span>`
    : values.map((value) => {
        const label = name === "studentCoachFilter" ? coaches.find((coach) => coach.id === value)?.name : value;
        return `<button class="student-filter-chip" type="button" data-action="remove-student-filter" data-filter-name="${escapeAttribute(name)}" data-filter-value="${escapeAttribute(value)}">${escapeHtml(label)} <span aria-hidden="true">×</span></button>`;
      }).join("");
  container.innerHTML = chips;
}

export function removeStudentFilterChip(name, value) {
  if (!checkedValues[name] || !choices[name].includes(value)) return;
  checkedValues[name].delete(value);
  if (![...checkedValues[name]].some((item) => item !== "all")) {
    checkedValues[name] = new Set(["all", ...choices[name]]);
  } else {
    checkedValues[name].delete("all");
  }
  renderFilterCheckboxes(name);
  renderFilterInputSummaries();
}

export function handleStudentFilterChange(event) {
  const input = event.target.closest("input[type='checkbox']");
  if (!input || !checkedValues[input.name]) return;
  changeFilterCheckbox(input.name, input.value, input.checked);
  renderFilterCheckboxes(input.name);
  renderFilterInputSummaries();
}

export function closeStudentFilterPanel(event) {
  const panelType = event.currentTarget.dataset.studentFilterPanel;
  const panel = panelType === "coach" ? elements.studentCoachFilterPanel : elements.studentRinkFilterPanel;
  if (!panel) return;
  setPanelOpen(panel, false);
  if (panelType === "coach" && elements.studentCoachSearch) elements.studentCoachSearch.value = "";
  if (panelType === "rink" && elements.studentRinkSearch) elements.studentRinkSearch.value = "";
}

export function openStudentFilterPanel(event) {
  const search = event.currentTarget;
  const panel = search === elements.studentCoachSearch ? elements.studentCoachFilterPanel : elements.studentRinkFilterPanel;
  const optionGroup = search === elements.studentCoachSearch ? elements.studentCoachFilterGroup : elements.studentRinkFilterGroup;
  if (!panel) return;
  if (panel.classList.contains("is-hidden")) {
    if (event.type !== "input") search.value = "";
    optionGroup?.querySelectorAll("label").forEach((label) => label.classList.remove("is-hidden"));
  }
  for (const other of [elements.studentCoachFilterPanel, elements.studentRinkFilterPanel]) if (other !== panel) setPanelOpen(other, false);
  setPanelOpen(panel, true);
}

export function handleStudentFilterSearch(event) {
  const search = event.currentTarget;
  const panel = search === elements.studentCoachSearch ? elements.studentCoachFilterGroup : elements.studentRinkFilterGroup;
  const query = search.value.trim().toLowerCase();
  if (!panel) return;
  openStudentFilterPanel(event);
  panel.querySelectorAll("label").forEach((label) => {
    const isAllOption = label.querySelector("input")?.value === "all";
    const matches = !query || label.textContent.toLowerCase().includes(query);
    label.classList.toggle("is-hidden", !isAllOption && !matches);
  });
}

function setPanelOpen(panel, open) {
  if (!panel) return;
  panel.classList.toggle("is-hidden", !open);
  panel.closest(".student-filter-group")?.classList.toggle("is-filter-open", open);
  const input = panel === elements.studentCoachFilterPanel ? elements.studentCoachSearch : elements.studentRinkSearch;
  input?.setAttribute("aria-expanded", String(open));
  input?.setAttribute("aria-controls", panel.id);
}
export function handleStudentFilterOutsideClick(event) {
  for (const panel of [elements.studentCoachFilterPanel, elements.studentRinkFilterPanel]) {
    if (!panel?.closest(".student-filter-group")?.contains(event.target)) setPanelOpen(panel, false);
  }
}
export function handleStudentFilterKeydown(event) {
  if (event.key !== "Escape") return;
  const group = event.target.closest(".student-filter-group"), panel = group?.querySelector(".student-filter-panel");
  if (!panel || panel.classList.contains("is-hidden")) return;
  event.preventDefault(); event.stopPropagation();
  const input = group.querySelector("input[type=search]");
  input?.focus(); setPanelOpen(panel, false);
}
export function handleStudentFilterFocusOut(event) {
  const group = event.target.closest(".student-filter-group");
  if (group && event.relatedTarget && !group.contains(event.relatedTarget)) setPanelOpen(group.querySelector(".student-filter-panel"), false);
}

function changeFilterCheckbox(name, value, checked) {
  const values = checkedValues[name];
  if (checked) values.add(value); else values.delete(value);
  if (value === "all") {
    const selectAll = checked || !choices[name].some((item) => values.has(item));
    checkedValues[name] = new Set(selectAll ? ["all", ...choices[name]] : []);
    return;
  }
  if (values.has("all") && !checked) {
    checkedValues[name] = new Set([value]);
  }
  const next = checkedValues[name];
  if (!choices[name].some((item) => next.has(item))) {
    checkedValues[name] = new Set(["all", ...choices[name]]);
  } else if (choices[name].every((item) => next.has(item))) {
    next.add("all");
  } else {
    next.delete("all");
  }
}

let renderedCatalog = '';
export function refreshStudentFilterCatalog() {
  const signature = JSON.stringify([coaches, rinks]);
  if (signature === renderedCatalog) return;
  renderedCatalog = signature;
  for (const [name, values] of Object.entries({ studentCoachFilter: coaches.map((coach) => coach.id), studentRinkFilter: [...rinks, 'Zoom'] })) {
    const previous = checkedValues[name];
    choices[name] = values;
    checkedValues[name] = previous.has('all') ? new Set(['all', ...values]) : new Set(values.filter((value) => previous.has(value)));
  }
  renderStudentFilterControls();
}

export function applyStudentBookingPreferences() {
  const data = studentProjection()?.data, preferences = data?.studentProfile?.preferences;
  if (!preferences) return;
  if (choices.studentCoachFilter.includes(preferences.coachId)) checkedValues.studentCoachFilter = new Set([preferences.coachId]);
  const rink = data.rinks?.find((rink) => rink.id === preferences.rinkId);
  if (rink && choices.studentRinkFilter.includes(rink.name)) checkedValues.studentRinkFilter = new Set([rink.name]);
  if (Number.isInteger(preferences.durationMinutes)) duration = preferences.durationMinutes;
  for (const name of Object.keys(choices)) renderFilterCheckboxes(name);
  renderFilterInputSummaries();
}
