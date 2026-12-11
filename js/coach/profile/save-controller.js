import { revealAccountField } from '../../ui/account-tabs.js';
import { recordProfileInputEdit } from "./draft.js";
import { coachUsesService, runCoachServiceOperation } from "../service-controller.js";
import { saveCoachProfile as saveServiceProfile } from "../../service/operations.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readProfileState, checkpointCoachProfileDraft, publishCoachProfileDraft } from "../../core/state.js";
import { isCoachProfileSaving } from "../header-status.js";
import * as pricing from "../../domain/pricing.mjs";
import { prepareProfileSave, replaceProfileFields } from "../../domain/profile-editing.mjs";
import { readProfileEdit, discardProfileEdit } from "./draft.js";
import { collectLessonCatalogFromForm } from "./lesson-controller.js";
import { getSelectedServedRinks, getSelectedTeachingDisciplines } from "./fields-controller.js";
import { renderCoachProfile, renderCoachProfileIdentity, captureCoachProfileInputs, acceptCoachProfileInputCheckpoint, hasUnprojectedCoachProfileInputs } from "./render.js";
import { syncLocationOptions } from "../availability/render.js";
import { refreshProfileFeedback, setProfileSaveStatus, setProfileSaving, showProfileMessage, showProfileSaveFailure } from "./status.js";
function discardProfileChanges() {
  const result = discardProfileEdit();
  if (!result.ok) { showProfileMessage(result.message, true); return; }
  refreshProfileFeedback();
  refreshProfileViews();
}

export function hasUnsavedCoachProfileChanges() {
  return readProfileState(currentCoachId).dirty || hasUnprojectedCoachProfileInputs();
}

function confirmDiscardProfileChanges() {
  if (!hasUnsavedCoachProfileChanges()) return true;
  const confirmed = window.confirm("你有尚未保存的更改，确定要放弃这些更改并离开吗？");
  if (confirmed) {
    discardProfileChanges();
  }
  return confirmed;
}
// Reconcile only represented checkbox choices. Unrepresented legacy values
// remain owned by the draft; merely saving another field must not erase them.
function collectProfileSelections(selector, previous, valueOf) {
  const inputs = [...elements.coachProfileForm.querySelectorAll(selector)];
  if (!inputs.length) return previous;
  const represented = new Set(inputs.map(valueOf));
  const checked = inputs.filter(input => input.checked).map(valueOf);
  if (!Array.isArray(previous) && !checked.length) return previous;
  const saved = Array.isArray(previous) ? previous : [];
  return [...saved.filter(value => !represented.has(value) || checked.includes(value)),
    ...checked.filter(value => !saved.includes(value))];
}

function saveCoachProfile(event) {
  event.preventDefault();
  if (isCoachProfileSaving()) return;
  renderCoachProfileIdentity();
  // Explicit submit checkpoint, including native/autofill values with no event.
  // Photo and Add-editor candidates keep their existing explicit confirmation.
  const profile = readProfileEdit();
  const lessons = collectLessonCatalogFromForm();
  const checkpoint = checkpointCoachProfileDraft(currentCoachId, replaceProfileFields(profile, {
    bio: elements.coachBio.value,
    specialties: collectProfileSelections('input[name="coachSpecialties"]', profile.specialties, input => input.value),
    selectedCustomSpecialties: collectProfileSelections('input[data-action="toggle-custom-specialty"]', profile.selectedCustomSpecialties, input => input.dataset.specialty),
    lessonOptions: lessons,
  }));
  if (!checkpoint.ok) { showProfileMessage(checkpoint.message, true); return; }
  refreshProfileFeedback();
  const candidate = prepareProfileSave(readProfileEdit(), {
    coachId: currentCoachId,
    rate: elements.coachRate.value,
    servedRinks: getSelectedServedRinks(),
    travelsToOtherRinks: elements.travelsToOtherRinks.value === "negotiable",
    travelConditions: elements.travelConditions.value,
    teachingDisciplines: getSelectedTeachingDisciplines(),
    lessonOptions: lessons,
  }, pricing);
  if (!candidate.ok) {
    const badPrice = lessons.findIndex(lesson => !pricing.isValidLessonPrice(lesson.price));
    const target = !pricing.isValidBasePrice(elements.coachRate.value) ? elements.coachRate
      : badPrice >= 0 ? elements.lessonOptionsList.querySelectorAll('.lesson-price-input')[badPrice]
      : document.getElementById('servedRinks').querySelector('input') || document.getElementById('servedRinks');
    revealAccountField(target, { focus: true });
    showProfileMessage(candidate.message, true); return;
  }
  // Retain all validated form fields in the draft even when durable publication fails.
  const prepared = checkpointCoachProfileDraft(currentCoachId, candidate.profile);
  if (!prepared.ok) { showProfileMessage(prepared.message, true); return; }
  if (coachUsesService()) {
    const submittedInputs = captureCoachProfileInputs();
    // Registration identity is projected from auth, never collected from DOM or
    // republished through this account form. Keep historical profile values in
    // their owner; omitted values stay on the server unchanged.
    const editable = Object.fromEntries(Object.entries(candidate.profile).filter(([key]) => !['name', 'email', 'registeredName', 'loginEmail'].includes(key)));
    return runCoachServiceOperation('profile-save', () => saveServiceProfile(editable), {
      busy: setProfileSaving,
      success() {
        if (captureCoachProfileInputs() !== submittedInputs && !readProfileState(currentCoachId).dirty) recordProfileInputEdit();
        refreshProfileFeedback();
        if (!readProfileState(currentCoachId).dirty) acceptCoachProfileInputCheckpoint();
        showProfileMessage(readProfileState(currentCoachId).dirty ? '提交的资料已保存，后来编辑仍未保存。' : '资料已保存。');
        // Inputs may include later native/IME/photo edits. The owner rebases them;
        // a server acknowledgement must never rebuild this form over them.
        syncLocationOptions();
      },
      failure(receipt) { showProfileSaveFailure(receipt.committed === true ? '已提交，等待同步确认。请刷新或确认原操作。' : receipt.message || '保存结果尚未确认，当前输入已保留。'); },
      message: '提交的资料已保存，未提交的修改已保留。',
    });
  }
  setProfileSaving(true);
  try {
    const result = publishCoachProfileDraft(currentCoachId, candidate.profile);
    if (!result.ok) { showProfileSaveFailure(result.message); return; }
    elements.photoMessage.textContent = "";
    refreshProfileFeedback();
    setProfileSaveStatus("已保存");
    showProfileMessage("已保存");
    refreshProfileViews();
  } finally {
    setProfileSaving(false);
  }
}

function refreshProfileViews() {
  renderCoachProfile();
  // Keep this synchronous: availability selectors observe the applied draft/saved profile.
  syncLocationOptions();
}

export { confirmDiscardProfileChanges, saveCoachProfile };
