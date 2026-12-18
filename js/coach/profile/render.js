import { renderCoachView } from '../react-view.js';
import { h, Fragment, renderInto, unmountFrom } from '../../ui/react.js';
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
  if (email) { renderCoachView(email, user?.email || ""); email.hidden = !user?.email; }
  renderCoachView(elements.coachProfileName, (readServiceContext().service ? accountName : profileName)
    || (!readServiceContext().service ? getCoach(currentCoachId)?.name : "")
    || "教练");
}

function renderCoachTeachingDisciplines(selectedValues) {
  const selected = new Set(normalizeCoachTeachingDisciplines(selectedValues));
  renderInto(elements.coachTeachingDisciplines, h(Fragment, null, ...coachTeachingDisciplineOptions.map(option => h('label', { key: option.id, className: 'coach-specialty-checkbox coach-discipline-checkbox' }, h('input', { type: 'checkbox', name: 'coachTeachingDisciplines', value: option.id, ref: node => { if (node) node.checked = selected.has(option.id); } }), option.label))));
}

export function renderCoachCustomSpecialties(
  values = readProfileEdit().customSpecialties,
  selectedValues = readProfileEdit().selectedCustomSpecialties,
) {
  const specialties = normalizeCustomCoachSpecialties(values);
  const selected = new Set(normalizeCustomCoachSpecialties(selectedValues));
  renderInto(elements.coachCustomSpecialties, h(Fragment, null, ...specialties.map(specialty => h('span', { key: specialty, className: 'coach-custom-specialty-item' },
    h('label', { className: 'coach-specialty-checkbox coach-custom-specialty' }, h('input', { type: 'checkbox', 'data-action': 'toggle-custom-specialty', 'data-specialty': specialty, 'aria-label': `选择专长 ${specialty}`, ref: node => { if (node) node.checked = selected.has(specialty); } }), specialty),
    h('button', { type: 'button', className: 'custom-specialty-delete', 'data-action': 'delete-custom-specialty', 'data-specialty': specialty, 'aria-label': `删除自定义专长 ${specialty}`, title: '删除自定义专长' }, h(DeleteIcon))))));
  elements.coachCustomSpecialties.hidden = !specialties.length;
}

function renderCoachSpecialtyOptions(selectedValues) {
  const selected = new Set(normalizeCoachSpecialties(selectedValues));
  renderInto(elements.coachSpecialtyOptions, h(Fragment, null, ...coachSpecialtyOptions.map(option => h('label', { key: option.id, className: 'coach-specialty-checkbox coach-specialty-preset' }, h('input', { type: 'checkbox', name: 'coachSpecialties', value: option.id, ref: node => { if (node) node.checked = selected.has(option.id); } }), option.label))));
}

export function renderLessonOptions() {
  const profile = readProfileEdit();
  for (const error of elements.lessonOptionsList.querySelectorAll('.lesson-row-error')) { unmountFrom(error); error.remove(); }
  renderInto(elements.lessonOptionsList, h(Fragment, null, ...profile.lessonOptions.map(lesson => h(LessonRow, { key: lesson.id, lesson }))));
  for (const node of elements.lessonOptionsList.querySelectorAll('input')) projectedInputs.set(node, inputValue(node));
  refreshAccountSections(elements.coachProfileForm);
}

function setPhotoPreview(element, photoUrl) {
  const coach = getCoach(currentCoachId);
  if (photoUrl) {
    renderInto(element, null);
    element.style.backgroundImage = `url("${photoUrl}")`;
    return;
  }
  element.style.backgroundImage = "";
  renderInto(element, coach.name.split(" ").map((part) => part[0]).join("").slice(0, 2));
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

function DeleteIcon() {
  return h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, h('path', { d: 'M9 3h6l1 2h4v2h-1l-1 14H6L5 7H4V5h4l1-2Zm-1.86 4 .75 12h8.22l.75-12H7.14ZM10 9h2v7h-2V9Zm4 0h2v7h-2V9Z' }));
}
function LessonRow({ lesson }) {
  const name = lessonDisplayName(lesson.name, '');
  const field = (className, type, value, label, constraints = {}) => h('input', { className, type, ...constraints, 'aria-label': label, defaultValue: value, ref: node => { if (node && node.value !== String(value)) node.value = value; } });
  return h('article', { className: 'lesson-option-row', 'data-lesson-id': lesson.id },
    field('lesson-name-input', 'text', name, '课程名称'),
    field('lesson-duration-input', 'number', lesson.duration, '课程时长（分钟）', { min: '15', max: '1440', step: '15' }),
    field('lesson-price-input', 'number', lesson.price, '课程价格（美元）', { min: '0', step: '0.01' }),
    h('button', { className: 'lesson-delete-button', type: 'button', 'data-action': 'remove-lesson', 'data-tooltip': '删除课程', 'aria-label': `删除 ${name}` }, h(DeleteIcon)));
}
export function disposeCoachProfileViews() {
  for (const node of [elements.coachTeachingDisciplines, elements.coachSpecialtyOptions, elements.coachCustomSpecialties, elements.lessonOptionsList, elements.coachPhotoPreview, elements.coachPhotoDialogPreview]) if (node) unmountFrom(node);
}

// A teardown receipt of raw native editor values, never saved business state.
// React unmount removes owned dynamic controls; recreate those roots before
// ordinary dirty-preserving service refresh decides whether it may repaint.
let suspendedInputs = null;
let suspendedActor = null;
const inputActor = () => JSON.stringify([currentCoachId, readServiceSession()?.user?.id || null]);
const editorKey = node => node.id ? `id:${node.id}`
  : node.closest('[data-lesson-id]') ? `lesson:${node.closest('[data-lesson-id]').dataset.lessonId}:${node.className}`
  : node.dataset.specialty ? `specialty:${node.dataset.specialty}`
  : `choice:${node.name}:${node.type}:${node.value}`;
export function suspendCoachProfileViews() {
  suspendedActor = inputActor();
  const nodes = [...elements.coachProfileForm.querySelectorAll('input,textarea,select')];
  suspendedInputs = nodes.map(node => ({
    key: editorKey(node), value: node.value, checked: node.checked, focused: node === node.ownerDocument.activeElement,
    start: node.selectionStart, end: node.selectionEnd, direction: node.selectionDirection,
  }));
}
export function resumeCoachProfileViews() {
  if (!suspendedInputs) return;
  const receipt = suspendedActor === inputActor() ? suspendedInputs : []; suspendedInputs = null; suspendedActor = null;
  const profile = readProfileEdit();
  renderCoachTeachingDisciplines(profile.teachingDisciplines);
  renderCoachSpecialtyOptions(profile.specialties);
  renderCoachCustomSpecialties(profile.customSpecialties, profile.selectedCustomSpecialties);
  renderLessonOptions(); renderProfilePhoto(); renderCoachProfileIdentity(profile);
  const nodes = new Map([...elements.coachProfileForm.querySelectorAll('input,textarea,select')].map(node => [editorKey(node), node]));
  for (const item of receipt) {
    const node = nodes.get(item.key); if (!node) continue;
    node.value = item.value; node.checked = item.checked;
    if (item.focused) {
      node.focus({ preventScroll: true });
      if (typeof item.start === 'number') node.setSelectionRange(item.start, item.end, item.direction);
    }
  }
}
