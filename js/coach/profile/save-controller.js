import { renderCoachView } from '../react-view.js';
import { openConfirmDialog } from "../../ui/confirm-dialog.js";
import { profileSectionFields, profileSectionValues } from './section-fields.js';
import { revealAccountField, finishAccountSection, refreshAccountSections } from '../../ui/account-sections.js';
import { recordProfileInputEdit } from "./draft.js";
import { coachUsesService, runCoachServiceOperation } from "../service-controller.js";
import { saveCoachProfile as saveServiceProfile } from "../../service/operations.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readProfileState, checkpointCoachProfileDraft, publishCoachProfileDraft, publishCoachProfileFields } from "../../core/state.js";
import { isCoachProfileSaving } from "../header-status.js";
import * as pricing from "../../domain/pricing.mjs";
import { lessonDurationError, prepareProfileSave, replaceProfileFields } from "../../domain/profile-editing.mjs";
import { readProfileEdit, discardProfileEdit } from "./draft.js";
import { collectLessonCatalogFromForm, showLessonRowError } from "./lesson-controller.js";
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

async function confirmDiscardProfileChanges() {
  if (!hasUnsavedCoachProfileChanges()) return true;
  const confirmed = await openConfirmDialog({
    title: "放弃未保存的更改？",
    message: "你有尚未保存的更改，确定要放弃这些更改并离开吗？",
    cancelLabel: "继续编辑",
    confirmLabel: "放弃更改",
    danger: true,
  });
  if (confirmed) discardProfileChanges();
  return confirmed;
}

// Leaving the profile runs `proceed` at once when nothing is unsaved;
// otherwise only after the coach confirms discarding the changes.
function afterDiscardingProfileChanges(proceed) {
  if (!hasUnsavedCoachProfileChanges()) { proceed(); return; }
  void confirmDiscardProfileChanges().then((confirmed) => { if (confirmed) proceed(); });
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
  const section = event.submitter?.dataset.sectionSave;
  if (section && !['basic', 'skating'].includes(section)) return;
  renderCoachProfileIdentity();
  // Explicit submit checkpoint, including native/autofill values with no event.
  // Photo and Add-editor candidates keep their existing explicit confirmation.
  const profile = readProfileEdit();
  const lessons = section === 'basic' ? profile.lessonOptions : collectLessonCatalogFromForm();
  const checkpoint = checkpointCoachProfileDraft(currentCoachId, replaceProfileFields(profile, {
    ...(!section || section === 'basic' ? { bio: elements.coachBio.value } : {}),
    ...(!section || section === 'skating' ? {
      specialties: collectProfileSelections('input[name="coachSpecialties"]', profile.specialties, input => input.value),
      selectedCustomSpecialties: collectProfileSelections('input[data-action="toggle-custom-specialty"]', profile.selectedCustomSpecialties, input => input.dataset.specialty),
      lessonOptions: lessons,
    } : {}),
  }));
  if (!checkpoint.ok) { showProfileMessage(checkpoint.message, true); return; }
  refreshProfileFeedback();
  const candidate = section === 'basic' ? { ok: true, profile: readProfileEdit() } : prepareProfileSave(readProfileEdit(), {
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
    const badDuration = lessons.findIndex(lesson => lessonDurationError(lesson.duration));
    const target = !pricing.isValidBasePrice(elements.coachRate.value) ? elements.coachRate
      : badDuration >= 0 ? showLessonRowError(badDuration, 'duration', lessonDurationError(lessons[badDuration].duration))
      : badPrice >= 0 ? showLessonRowError(badPrice, 'price', candidate.message)
      : document.getElementById('servedRinks').querySelector('input') || document.getElementById('servedRinks');
    revealAccountField(target, { focus: true });
    showProfileMessage(candidate.message, true); return;
  }
  // Retain all validated form fields in the draft even when durable publication fails.
  const prepared = checkpointCoachProfileDraft(currentCoachId, candidate.profile);
  if (!prepared.ok) { showProfileMessage(prepared.message, true); return; }
  const sectionProfile = section ? { ...readProfileState(currentCoachId).saved, ...profileSectionValues(candidate.profile, section) } : candidate.profile;
  const inputRoot = section ? elements.coachProfileForm.querySelector(`[data-account-section="${section}"]`) : elements.coachProfileForm;
  const submittedNative = [...inputRoot.querySelectorAll('input,textarea,select')].map(node => [node, node.value, node.checked]);
  const unchanged = () => submittedNative.every(([node, value, checked]) => node.isConnected && node.value === value && node.checked === checked);
  function accepted() {
    const changedNative = captureCoachProfileInputs() !== submittedInputs;
    if (changedNative && !readProfileState(currentCoachId).dirty) recordProfileInputEdit();
    const current = readProfileState(currentCoachId);
    // Photo confirmation and catalog commands can change this portion without
    // changing any original native input. The older receipt cannot finish it.
    const sectionClean = !section || profileSectionFields[section].every(key => JSON.stringify(current.effective[key]) === JSON.stringify(current.saved[key]));
    if (unchanged() && sectionClean) {
      acceptCoachProfileInputCheckpoint(section);
      if (section) finishAccountSection(elements.coachProfileForm, section);
    } else refreshAccountSections(elements.coachProfileForm);
    // Another section's eventless native input is still an edit even if this
    // receipt cleared the matching owner candidate. Register it explicitly in
    // this save command, never from ordinary rendering/status projection.
    if (!readProfileState(currentCoachId).dirty && hasUnprojectedCoachProfileInputs()) recordProfileInputEdit();
  }
  const submittedInputs = captureCoachProfileInputs();
  if (coachUsesService()) {
    // Registration identity is projected from auth, never collected from DOM or
    // republished through this account form. Keep historical profile values in
    // their owner; omitted values stay on the server unchanged.
    const editable = Object.fromEntries(Object.entries(section ? { coachId: currentCoachId, ...profileSectionValues(sectionProfile, section) } : sectionProfile).filter(([key]) => !['name', 'email', 'registeredName', 'loginEmail'].includes(key)));
    return runCoachServiceOperation('profile-save', () => saveServiceProfile(editable), {
      busy: setProfileSaving,
      success() {
        accepted();
        refreshProfileFeedback();
        showProfileMessage(hasUnsavedCoachProfileChanges() ? '提交的资料已保存，其他修改仍未保存。' : '资料已保存。');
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
    const result = section
      ? publishCoachProfileFields(currentCoachId, sectionProfile, profileSectionFields[section])
      : publishCoachProfileDraft(currentCoachId, sectionProfile);
    if (!result.ok) { showProfileSaveFailure(result.message); return; }
    accepted();
    renderCoachView(elements.photoMessage, "");
    refreshProfileFeedback();
    setProfileSaveStatus("已保存");
    showProfileMessage(section && hasUnsavedCoachProfileChanges() ? "提交的资料已保存，其他修改仍未保存。" : "已保存");
    if (!section) refreshProfileViews();
    else syncLocationOptions();
  } finally {
    setProfileSaving(false);
  }
}

function refreshProfileViews() {
  renderCoachProfile();
  // Keep this synchronous: availability selectors observe the applied draft/saved profile.
  syncLocationOptions();
}

export { afterDiscardingProfileChanges, confirmDiscardProfileChanges, saveCoachProfile };
