import { renderCoachView } from '../react-view.js';
import { h, renderInto, unmountFrom } from '../../ui/react.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readScheduleState, captureCoachProfileUndo, recordCoachProfileUndo } from "../../core/state.js";
import { todayIso } from "../../core/utils-data.js";
import * as pricing from "../../domain/pricing.mjs";
import { addCatalogLesson, editCatalogLesson, removeCatalogLesson, defaultLessonPrice } from "../../domain/lesson-catalog.mjs";
import { readProfileEdit, changeProfileBasePrice, replaceProfileLessons, recordProfileInputEdit } from "./draft.js";
import { refreshProfileFeedback, showProfileMessage } from "./status.js";
import { renderLessonOptions } from "./render.js";
let newLessonPriceIsCustom = false;
const errorRoots = new Set();
export function disposeLessonErrors() { for (const node of errorRoots) { unmountFrom(node); node.remove(); } errorRoots.clear(); }
function setLessonFieldError(input, errorElement, message = "") {
  renderCoachView(errorElement, message);
  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

// Saved-lesson rows get the same field-level feedback as the add form: the
// message sits right under the row and the offending input turns red.
function clearLessonRowError(row) {
  row.querySelectorAll('[aria-invalid="true"]').forEach((input) => input.removeAttribute("aria-invalid"));
  row.querySelectorAll('[aria-describedby^="lessonRowError-"]').forEach((input) => input.removeAttribute("aria-describedby"));
  const next = row.nextElementSibling;
  if (next?.matches(".lesson-row-error")) { unmountFrom(next); errorRoots.delete(next); next.remove(); }
}
function showLessonRowError(index, field, message) {
  const row = elements.lessonOptionsList.querySelectorAll(".lesson-option-row")[index];
  if (!row) return null;
  clearLessonRowError(row);
  const input = row.querySelector(field === "duration" ? ".lesson-duration-input" : ".lesson-price-input");
  const error = document.createElement("p");
  error.className = "lesson-field-error lesson-row-error";
  error.id = `lessonRowError-${index}`;
  error.setAttribute("role", "alert");
  renderInto(error, h('span', null, message));
  errorRoots.add(error);
  row.after(error);
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", error.id);
  return input;
}

function clearLessonOptionErrors() {
  setLessonFieldError(elements.lessonName, elements.lessonNameError);
  setLessonFieldError(elements.lessonDuration, elements.lessonDurationError);
  setLessonFieldError(elements.lessonPrice, elements.lessonPriceError);
}

function openLessonOptionEditor() {
  clearLessonOptionErrors();
  elements.lessonOptionEditor.hidden = false;
  elements.openLessonOptionEditor.hidden = true;
  elements.openLessonOptionEditor.setAttribute("aria-expanded", "true");
  elements.lessonName.focus();
}

function closeLessonOptionEditor({ restoreFocus = true } = {}) {
  elements.lessonName.value = "";
  elements.lessonDuration.value = "";
  elements.lessonPrice.value = "";
  newLessonPriceIsCustom = false;
  clearLessonOptionErrors();
  elements.lessonOptionEditor.hidden = true;
  elements.openLessonOptionEditor.hidden = false;
  elements.openLessonOptionEditor.setAttribute("aria-expanded", "false");
  if (restoreFocus) elements.openLessonOptionEditor.focus();
}

function addLessonOption() {
  clearLessonOptionErrors();
  const result = addCatalogLesson(readProfileEdit().lessonOptions, {
    name: elements.lessonName.value, duration: elements.lessonDuration.value, price: elements.lessonPrice.value,
  }, { now: () => Date.now() }, pricing);
  if (!result.ok) {
    if (result.errors.duration) setLessonFieldError(elements.lessonDuration, elements.lessonDurationError, result.errors.duration);
    if (result.errors.price) setLessonFieldError(elements.lessonPrice, elements.lessonPriceError, result.errors.price);
    return;
  }
  replaceProfileLessons(result.catalog);
  closeLessonOptionEditor();
  refreshProfileFeedback("已添加课程，记得保存更改。");
  renderLessonOptions();
}

function updateNewLessonDefaultPrice() {
  if (newLessonPriceIsCustom) return;
  elements.lessonPrice.value = defaultLessonPrice(elements.coachRate.value, elements.lessonDuration.value, pricing);
}

function handleBasePriceInput() {
  if (pricing.isValidBasePrice(elements.coachRate.value)) {
    changeProfileBasePrice(Number(elements.coachRate.value));
  } else {
    recordProfileInputEdit();
  }
  refreshProfileFeedback("有未保存的更改。");
  updateNewLessonDefaultPrice();
}

function handleNewLessonDurationInput() {
  setLessonFieldError(elements.lessonDuration, elements.lessonDurationError);
  newLessonPriceIsCustom = false;
  updateNewLessonDefaultPrice();
}
function handleNewLessonPriceInput() {
  setLessonFieldError(elements.lessonPrice, elements.lessonPriceError);
  newLessonPriceIsCustom = true;
}
// Row errors clear while the coach types, not on blur: the change event fires
// when focus moves to 「保存」, and removing the message then shifts the button
// out from under the pointer so the first click is lost.
function handleLessonOptionInput(event) {
  const row = event.target.closest(".lesson-option-row");
  if (row) clearLessonRowError(row);
}
function handleLessonOptionChange(event) {
  const row = event.target.closest(".lesson-option-row");
  if (!row) return;
  const result = editCatalogLesson(readProfileEdit().lessonOptions, row.dataset.lessonId, collectLessonRow(row));
  if (!result.ok) return;
  replaceProfileLessons(result.catalog);
  refreshProfileFeedback("有未保存的课程价格更改。");
}

function handleLessonOptionClick(event) {
  const button = event.target.closest("button[data-action='remove-lesson']");
  if (!button) return;
  const result = removeCatalogLesson(readProfileEdit().lessonOptions, button.closest(".lesson-option-row").dataset.lessonId,
    readScheduleState().slots, currentCoachId, { today: todayIso() });
  if (!result.ok) {
    if (result.message) showProfileMessage(result.message, true);
    return;
  }
  recordCoachProfileUndo(captureCoachProfileUndo(currentCoachId));
  replaceProfileLessons(result.catalog);
  refreshProfileFeedback();
  renderLessonOptions();
  showProfileMessage("已移除课程，保存后生效", false, true);
}

function collectLessonRow(row) {
  return { name: row.querySelector(".lesson-name-input").value,
    duration: row.querySelector(".lesson-duration-input").value,
    price: row.querySelector(".lesson-price-input").value };
}

function collectLessonCatalogFromForm() {
  // Submit is a final form-input checkpoint (including autofill without change events).
  // Apply each row to the draft catalog; DOM never supplies historical/unknown fields.
  let catalog = readProfileEdit().lessonOptions;
  for (const row of elements.lessonOptionsList.querySelectorAll(".lesson-option-row")) {
    const result = editCatalogLesson(catalog, row.dataset.lessonId, collectLessonRow(row), { saving: true });
    if (result.ok) catalog = result.catalog;
  }
  return catalog;
}

export { showLessonRowError, addLessonOption, closeLessonOptionEditor, handleLessonOptionChange, handleLessonOptionInput, handleLessonOptionClick, handleBasePriceInput, handleNewLessonDurationInput, handleNewLessonPriceInput, openLessonOptionEditor, collectLessonCatalogFromForm };
