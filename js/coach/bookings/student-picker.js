import { h, Fragment, renderInto } from "../../ui/react.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { positionCoachBookingStudentPanel } from "./student-picker-layout.js";
import {
  getAppliedCoachBookingStudentKeys,
  setAppliedCoachBookingStudentKeys
} from "./filter-state.js";
let isOpen = false;
let activeIndex = -1;
let draftKeys = /* @__PURE__ */ new Set();
let searchQuery = "";
function matchingStudents(students) {
  const query = searchQuery.trim().toLocaleLowerCase();
  return query ? students.filter((student) => `${student.name} ${student.email}`.toLocaleLowerCase().includes(query)) : students;
}
function selectedStudents(students) {
  const appliedKeys = getAppliedCoachBookingStudentKeys();
  return students.filter((student) => appliedKeys?.includes(student.key));
}
function closedLabel(students) {
  if (getAppliedCoachBookingStudentKeys() === null) return "全部学生";
  const selected = selectedStudents(students);
  return selected.length ? selected.map((student) => student.name).join("\n") : "未选学生";
}
function duplicateNames(students) {
  const counts = /* @__PURE__ */ new Map();
  for (const student of students) {
    const name = String(student.name || "").trim().toLocaleLowerCase();
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name));
}
function renderOptions(students) {
  const matches = matchingStudents(students);
  const duplicates = duplicateNames(students);
  activeIndex = matches.length && activeIndex >= 0 ? Math.min(activeIndex, matches.length - 1) : -1;
  const nodes = matches.map((student, index) => h("label", { key: student.key, id: `coachStudentOption${index}`, className: `coach-student-option${index === activeIndex ? " is-active" : ""}`, "data-student-key": student.key, role: "option", "aria-selected": String(draftKeys.has(student.key)) },
      h("input", { type: "checkbox", checked: draftKeys.has(student.key), readOnly: true, "data-student-key": student.key }),
      h("span", { className: "coach-student-option-copy" },
      h("strong", null, student.name), duplicates.has(String(student.name || "").trim().toLocaleLowerCase()) && student.email && h("span", null, student.email))));
  renderInto(elements.coachBookingStudentOptions,
      h(Fragment, null, nodes.length ? nodes : h("p", { className: "coach-student-empty" }, "未找到匹配学生")));
  elements.coachBookingStudentStatus.textContent = nodes.length ? `找到 ${nodes.length} 位学生` : "未找到匹配学生";
  elements.coachBookingStudentSearch.setAttribute("aria-activedescendant", activeIndex >= 0 ? `coachStudentOption${activeIndex}` : "");
}
function renderCoachBookingStudentPicker(students) {
  const trigger = elements.coachBookingStudentTrigger;
  if (!trigger) return;
  trigger.setAttribute("aria-expanded", String(isOpen));
  elements.coachBookingStudentSummary.textContent = closedLabel(students);
  elements.coachBookingStudentResults.hidden = !isOpen;
  if (!isOpen) {
    elements.coachBookingStudentSearch.removeAttribute("aria-activedescendant");
    return;
  }
  renderOptions(students);
  const clearSearch = elements.coachBookingStudentResults.querySelector('[data-student-action="clear-search"]');
  clearSearch.hidden = !searchQuery;
  elements.coachBookingStudentDraftCount.textContent = `已选 ${draftKeys.size} 位学生`;
  const apply = elements.coachBookingStudentResults.querySelector('[data-student-action="apply"]');
  apply.disabled = false;
  elements.coachBookingStudentValidation.hidden = true;
  const selectMatches = elements.coachBookingStudentResults.querySelector('[data-student-action="select-matches"]');
  const matches = matchingStudents(students);
  const count = matches.filter((student) => draftKeys.has(student.key)).length;
  selectMatches.checked = matches.length > 0 && count === matches.length;
  selectMatches.indeterminate = count > 0 && count < matches.length;
  selectMatches.disabled = matches.length === 0;
  selectMatches.nextElementSibling.textContent = searchQuery.trim() ? "全选搜索结果" : "全选";
  positionCoachBookingStudentPanel();
}
function openCoachBookingStudentPicker(students) {
  if (isOpen) return;
  isOpen = true;
  searchQuery = "";
  const appliedKeys = getAppliedCoachBookingStudentKeys();
  draftKeys = new Set(appliedKeys === null ? students.map((student) => student.key) : appliedKeys);
  activeIndex = -1;
  elements.coachBookingStudentSearch.value = "";
  renderCoachBookingStudentPicker(students);
}
function closeCoachBookingStudentPicker(students, { restoreFocus = false } = {}) {
  if (!isOpen) return;
  isOpen = false;
  activeIndex = -1;
  draftKeys = /* @__PURE__ */ new Set();
  searchQuery = "";
  elements.coachBookingStudentSearch.value = "";
  renderCoachBookingStudentPicker(students);
  if (restoreFocus) elements.coachBookingStudentTrigger.focus();
}
function toggleCoachBookingStudentPicker(students) {
  if (isOpen) closeCoachBookingStudentPicker(students, { restoreFocus: true });
  else openCoachBookingStudentPicker(students);
}
function updateCoachBookingStudentSearch(students, query) {
  if (!isOpen) openCoachBookingStudentPicker(students);
  searchQuery = query;
  activeIndex = -1;
  renderCoachBookingStudentPicker(students);
}
function toggleDraftStudent(students, studentKey) {
  if (!studentKey) return;
  if (draftKeys.has(studentKey)) draftKeys.delete(studentKey);
  else draftKeys.add(studentKey);
  renderCoachBookingStudentPicker(students);
}
function selectMatchingStudents(students) {
  const matches = matchingStudents(students);
  const allSelected = matches.length > 0 && matches.every((student) => draftKeys.has(student.key));
  for (const student of matches) {
    if (allSelected) draftKeys.delete(student.key);
    else draftKeys.add(student.key);
  }
  renderCoachBookingStudentPicker(students);
}
function clearDraftStudents(students) {
  draftKeys.clear();
  activeIndex = -1;
  renderCoachBookingStudentPicker(students);
}
function applyCoachBookingStudentPicker(students) {
  setAppliedCoachBookingStudentKeys([...draftKeys], students);
  closeCoachBookingStudentPicker(students, { restoreFocus: true });
  return true;
}
function moveCoachBookingStudentHighlight(students, direction) {
  const matches = matchingStudents(students);
  if (!isOpen) {
    openCoachBookingStudentPicker(students);
    return;
  }
  if (!matches.length) return;
  activeIndex = activeIndex < 0 ? direction > 0 ? 0 : matches.length - 1 : (activeIndex + direction + matches.length) % matches.length;
  renderCoachBookingStudentPicker(students);
  elements.coachBookingStudentOptions.querySelector(".is-active")?.scrollIntoView?.({ block: "nearest" });
}
function getHighlightedCoachBookingStudentKey(students) {
  return matchingStudents(students)[activeIndex]?.key;
}
function isCoachBookingStudentPickerOpen() {
  return isOpen;
}
export {
  applyCoachBookingStudentPicker,
  clearDraftStudents,
  closeCoachBookingStudentPicker,
  getHighlightedCoachBookingStudentKey,
  isCoachBookingStudentPickerOpen,
  moveCoachBookingStudentHighlight,
  openCoachBookingStudentPicker,
  renderCoachBookingStudentPicker,
  selectMatchingStudents,
  toggleCoachBookingStudentPicker,
  toggleDraftStudent,
  updateCoachBookingStudentSearch
};
