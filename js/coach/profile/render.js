import { refreshAccountSections } from '../../ui/account-sections.js';
import { lessonDisplayName } from '../../domain/lesson-catalog.mjs';
import { currentCoachId, readServiceSession, readServiceContext } from "../../core/config.js";
import {
  coachSpecialtyOptions,
  coachTeachingDisciplineOptions,
  normalizeCoachSpecialties,
  normalizeCoachTeachingDisciplines,
  normalizeCustomCoachSpecialties,
} from "../../domain/coach-profile.mjs";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { readProfileEdit } from "./draft.js";
import { escapeAttribute } from "../../ui/safe-html.mjs";
import { getCoach } from "../../core/utils-data.js";

// View-local receipt of the last full form projection. It is not a profile
// draft: native autofill/IME may update inputs before emitting owner commands.
let projectedInputs = new WeakMap();
const inputValue = node => JSON.stringify([node.value, node.checked]);
export function captureCoachProfileInputs() {
  return JSON.stringify([...elements.coachProfileForm.querySelectorAll('input,textarea,select')].map(node => [node.id, node.value, node.checked]));
}
export function hasUnprojectedCoachProfileInputs() { return [...elements.coachProfileForm.querySelectorAll('input,textarea,select')].some(node => projectedInputs.get(node) !== inputValue(node)); }
// An acknowledged save can accept the unchanged form without repainting it.
export function acceptCoachProfileInputCheckpoint(section) {
  const root = section ? elements.coachProfileForm.querySelector(`[data-account-section="${section}"]`) : elements.coachProfileForm;
  for (const node of root.querySelectorAll('input,textarea,select')) projectedInputs.set(node, inputValue(node));
}
export function renderCoachProfile({ section } = {}) {
  renderProfileFields(section);
  if (!section || section === 'basic') renderProfilePhoto();
  acceptCoachProfileInputCheckpoint(section);
  refreshAccountSections(elements.coachProfileForm);
}

function renderProfileFields(section) {
  const profile = readProfileEdit();
  renderCoachProfileIdentity(profile);
  if (!section || section === 'basic') elements.coachBio.value = typeof profile.bio === "string" ? profile.bio : "";
  if (section === 'basic') return;
  elements.coachRate.value = profile.rate;
  renderCoachTeachingDisciplines(profile.teachingDisciplines);
  renderCoachSpecialtyOptions(profile.specialties);
  renderCoachCustomSpecialties(profile.customSpecialties, profile.selectedCustomSpecialties);
  document.querySelectorAll("#servedRinks input[name=servedRinks]").forEach((input) => {
    input.checked = profile.servedRinks.includes(input.value);
  });
  elements.travelsToOtherRinks.value = profile.travelsToOtherRinks ? "negotiable" : "no";
  elements.travelConditions.value = typeof profile.travelConditions === "string" ? profile.travelConditions : "";
  elements.travelConditionsLabel.classList.toggle("is-hidden", !profile.travelsToOtherRinks);
  renderLessonOptions();
}

export function renderCoachProfileIdentity(profile = readProfileEdit()) {
  const profileName = typeof profile.name === "string" ? profile.name.trim() : "";
  const user = readServiceSession()?.user;
  const accountName = typeof user?.name === "string" ? user.name : "";
  const context = readServiceContext();
  const previewCoachId = typeof currentCoachId === "string" && currentCoachId.trim() && !context.reloadRequired
    && (!context.service || user?.role === "coach" && user.coachId === currentCoachId) ? currentCoachId : "";
  if (previewCoachId) {
    elements.previewCoachProfile.setAttribute("href", `profile.html?coach=${encodeURIComponent(previewCoachId)}`);
    elements.previewCoachProfile.removeAttribute("aria-disabled");
  } else {
    elements.previewCoachProfile.removeAttribute("href");
    elements.previewCoachProfile.setAttribute("aria-disabled", "true");
  }

  const email = elements.coachProfileForm.querySelector('[data-coach-login-email]');
  if (email) { email.textContent = user?.email || ""; email.hidden = !user?.email; }
  elements.coachProfileName.textContent = (readServiceContext().service ? accountName : profileName)
    || (!readServiceContext().service ? getCoach(currentCoachId)?.name : "")
    || "教练";
}

function renderCoachTeachingDisciplines(selectedValues) {
  const selected = new Set(normalizeCoachTeachingDisciplines(selectedValues));
  elements.coachTeachingDisciplines.replaceChildren(...coachTeachingDisciplineOptions.map((option) => {
    const label = document.createElement("label");
    label.className = "coach-specialty-checkbox coach-discipline-checkbox";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "coachTeachingDisciplines";
    input.value = option.id;
    input.checked = selected.has(option.id);
    label.append(input, document.createTextNode(option.label));
    return label;
  }));
}

export function renderCoachCustomSpecialties(
  values = readProfileEdit().customSpecialties,
  selectedValues = readProfileEdit().selectedCustomSpecialties,
) {
  const specialties = normalizeCustomCoachSpecialties(values);
  const selected = new Set(normalizeCustomCoachSpecialties(selectedValues));
  elements.coachCustomSpecialties.replaceChildren(...specialties.map((specialty) => {
    const item = document.createElement("span");
    item.className = "coach-custom-specialty-item";
    const label = document.createElement("label");
    label.className = "coach-specialty-checkbox coach-custom-specialty";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = selected.has(specialty);
    input.dataset.action = "toggle-custom-specialty";
    input.dataset.specialty = specialty;
    input.setAttribute("aria-label", `选择专长 ${specialty}`);
    label.append(input, document.createTextNode(specialty));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "custom-specialty-delete";
    remove.dataset.action = "delete-custom-specialty";
    remove.dataset.specialty = specialty;
    remove.setAttribute("aria-label", `删除自定义专长 ${specialty}`);
    remove.title = "删除自定义专长";
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 3h6l1 2h4v2h-1l-1 14H6L5 7H4V5h4l1-2Zm-1.86 4 .75 12h8.22l.75-12H7.14ZM10 9h2v7h-2V9Zm4 0h2v7h-2V9Z" /></svg>';
    item.append(label, remove);
    return item;
  }));
  elements.coachCustomSpecialties.hidden = !specialties.length;
}

function renderCoachSpecialtyOptions(selectedValues) {
  const selected = new Set(normalizeCoachSpecialties(selectedValues));
  elements.coachSpecialtyOptions.replaceChildren(...coachSpecialtyOptions.map((option) => {
    const label = document.createElement("label");
    label.className = "coach-specialty-checkbox coach-specialty-preset";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "coachSpecialties";
    input.value = option.id;
    input.checked = selected.has(option.id);
    label.append(input, document.createTextNode(option.label));
    return label;
  }));
}

export function renderLessonOptions() {
  const profile = readProfileEdit();
  elements.lessonOptionsList.innerHTML = profile.lessonOptions.map((lesson) => {
    const displayName = lessonDisplayName(lesson.name, "");
    return `
      <article class="lesson-option-row" data-lesson-id="${escapeAttribute(lesson.id)}">
        <input class="lesson-name-input" type="text" value="${escapeAttribute(displayName)}" aria-label="课程名称" />
        <input class="lesson-duration-input" type="number" min="15" max="1440" step="15" value="${escapeAttribute(lesson.duration)}" aria-label="课程时长（分钟）" />
        <input class="lesson-price-input" type="number" min="0" step="0.01" value="${escapeAttribute(lesson.price)}" aria-label="课程价格（美元）" />
        <button class="lesson-delete-button" type="button" data-action="remove-lesson" data-tooltip="删除课程" aria-label="删除 ${escapeAttribute(displayName)}">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 3h6l1 2h4v2h-1l-1 14H6L5 7H4V5h4l1-2Zm-1.86 4 .75 12h8.22l.75-12H7.14ZM10 9h2v7h-2V9Zm4 0h2v7h-2V9Z" /></svg>
        </button>
      </article>`;
  }).join("");
  for (const node of elements.lessonOptionsList.querySelectorAll('input')) projectedInputs.set(node, inputValue(node));
  refreshAccountSections(elements.coachProfileForm);
}

function setPhotoPreview(element, photoUrl) {
  const coach = getCoach(currentCoachId);
  if (photoUrl) {
    element.textContent = "";
    element.style.backgroundImage = `url("${photoUrl}")`;
    return;
  }
  element.style.backgroundImage = "";
  element.textContent = coach.name.split(" ").map((part) => part[0]).join("").slice(0, 2);
}

export function setCoachPhotoPreview(photoUrl) {
  setPhotoPreview(elements.coachPhotoPreview, photoUrl);
}

export function setCoachPhotoDialogPreview(photoUrl) {
  setPhotoPreview(elements.coachPhotoDialogPreview, photoUrl);
}

function renderProfilePhoto() {
  setCoachPhotoPreview(readProfileEdit().photoUrl || "");
}
