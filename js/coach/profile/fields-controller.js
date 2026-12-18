import { renderCoachView } from '../react-view.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { rinks, readServiceContext, currentCoachId } from "../../core/config.js";
import { normalizeCoachTeachingDisciplines } from "../../domain/coach-profile.mjs";
import { addProfileSpecialty, selectProfileSpecialty, removeProfileSpecialty } from "../../domain/profile-editing.mjs";
import { readProfileEdit, replaceProfileEdit, changeProfileBio, changeProfileTeachingDisciplines, changeProfileSpecialties, changeProfileLocations, changeProfileTravelPreference, changeProfileTravelConditions } from "./draft.js";
import { renderCoachCustomSpecialties, renderCoachProfile, renderCoachProfileIdentity, hasUnprojectedCoachProfileInputs } from "./render.js";
import { syncLocationOptions } from "../availability/render.js";
import { refreshProfileFeedback } from "./status.js";
import { readProfileState } from "../../core/state.js";
import { renderCoachRinkDirectory } from "./rink-directory.js";

// Complete service facts update saved data in core. Native raw form inputs
// remain a view concern until an input/change/submit command checkpoints them.
export function refreshCoachProfileFromService() {
  renderCoachProfileIdentity();
  if (!readProfileState(currentCoachId).dirty && !hasUnprojectedCoachProfileInputs()) {
    renderCoachRinkDirectory();
    renderCoachProfile();
  } else renderCoachRinkDirectory({ preserveInputs: true });
}
function getSelectedServedRinks() {
  const selectedRinks = new Set(Array.from(document.querySelectorAll("#servedRinks input[name=servedRinks]")).filter((input) => input.checked).map((input) => input.value));
  return readServiceContext().service ? [...selectedRinks] : rinks.filter(rink => selectedRinks.has(rink));
}
function getSelectedTeachingDisciplines() {
  return normalizeCoachTeachingDisciplines(
    [...elements.coachTeachingDisciplines.querySelectorAll('input[name="coachTeachingDisciplines"]:checked')]
      .map((input) => input.value),
  );
}
function previewServedRinksChange() {
  const servedRinks = getSelectedServedRinks();
  if (!servedRinks.length) return;
  changeProfileLocations(servedRinks);
  refreshProfileFeedback("有未保存的更改。");
  syncLocationOptions();
}
function handleCoachBioInput() {
  changeProfileBio(elements.coachBio.value);
  refreshProfileFeedback("有未保存的个人介绍更改。");
}
function handleCoachTeachingDisciplinesChange() {
  changeProfileTeachingDisciplines(getSelectedTeachingDisciplines());
  refreshProfileFeedback("有未保存的教学项目更改。");
}
function handleCoachSpecialtiesChange() {
  const specialties = [...elements.coachSpecialtyOptions.querySelectorAll('input[name="coachSpecialties"]:checked')]
    .map((input) => input.value);
  changeProfileSpecialties(specialties);
  refreshProfileFeedback("有未保存的教学专长更改。");
}

function showCustomSpecialtyMessage(message, isError = false) {
  renderCoachView(elements.customSpecialtyMessage, message);
  elements.customSpecialtyMessage.classList.toggle("error", isError);
}

function closeCustomSpecialtyEditor({ restoreFocus = true } = {}) {
  elements.customSpecialtyEditor.hidden = true;
  elements.toggleCustomSpecialty.hidden = false;
  elements.toggleCustomSpecialty.setAttribute("aria-expanded", "false");
  elements.customSpecialtyInput.value = "";
  showCustomSpecialtyMessage("");
  if (restoreFocus) elements.toggleCustomSpecialty.focus();
}

function toggleCustomSpecialtyEditor() {
  elements.customSpecialtyEditor.hidden = false;
  elements.toggleCustomSpecialty.hidden = true;
  elements.toggleCustomSpecialty.setAttribute("aria-expanded", "true");
  showCustomSpecialtyMessage("");
  elements.customSpecialtyInput.focus();
}

function addCustomSpecialty() {
  const result = addProfileSpecialty(readProfileEdit(), elements.customSpecialtyInput.value);
  if (!result.ok) { showCustomSpecialtyMessage(result.message, true); return; }
  replaceProfileEdit(result.draft);
  elements.customSpecialtyInput.value = "";
  showCustomSpecialtyMessage("");
  renderCoachCustomSpecialties(result.draft.customSpecialties, result.draft.selectedCustomSpecialties);
  refreshProfileFeedback("有未保存的教学专长更改。");
  closeCustomSpecialtyEditor();
}

function handleCustomSpecialtyKeydown(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    addCustomSpecialty();
  } else if (event.key === "Escape") {
    event.preventDefault();
    closeCustomSpecialtyEditor();
  }
}

function handleCustomSpecialtyChange(event) {
  const input = event.target.closest('input[data-action="toggle-custom-specialty"]');
  if (!input) return;
  replaceProfileEdit(selectProfileSpecialty(readProfileEdit(), input.dataset.specialty, input.checked));
  refreshProfileFeedback("有未保存的教学专长更改。");
}

function handleCustomSpecialtyDelete(event) {
  const button = event.target.closest('button[data-action="delete-custom-specialty"]');
  if (!button) return;
  const profile = removeProfileSpecialty(readProfileEdit(), button.dataset.specialty);
  replaceProfileEdit(profile);
  renderCoachCustomSpecialties(profile.customSpecialties, profile.selectedCustomSpecialties);
  refreshProfileFeedback("有未保存的教学专长更改。");
}

function handleTravelPreferenceChange() {
  const travelsToOtherRinks = elements.travelsToOtherRinks.value === "negotiable";
  changeProfileTravelPreference(travelsToOtherRinks);
  elements.travelConditionsLabel.classList.toggle("is-hidden", !travelsToOtherRinks);
  refreshProfileFeedback("有未保存的更改。");
}

function handleTravelConditionsInput() {
  changeProfileTravelConditions(elements.travelConditions.value);
  refreshProfileFeedback("有未保存的更改。");
}


export { handleCoachBioInput, handleCoachTeachingDisciplinesChange, handleCoachSpecialtiesChange, addCustomSpecialty, handleCustomSpecialtyChange, handleCustomSpecialtyDelete, handleCustomSpecialtyKeydown, handleTravelConditionsInput, handleTravelPreferenceChange, previewServedRinksChange, closeCustomSpecialtyEditor, toggleCustomSpecialtyEditor, getSelectedServedRinks, getSelectedTeachingDisciplines };
