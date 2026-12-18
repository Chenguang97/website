import { renderCoachView } from '../react-view.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readProfileState } from "../../core/state.js";
import { renderCoachHeaderSave, setCoachHeaderSaveFeedback, setCoachProfileSaving } from "../header-status.js";

export function showProfileMessage(message, isError = false, showUndo = false) {
  renderCoachView(elements.profileMessage, message);
  elements.profileMessage.style.color = isError ? "var(--red)" : "var(--brand)";
  elements.undoProfileChange.hidden = !showUndo;
}

export function setProfileSaveStatus(message, tone = "saved") {
  setCoachHeaderSaveFeedback("profile", message, tone);
}

export function refreshProfileFeedback(message = "") {
  const isDirty = readProfileState(currentCoachId).dirty;
  setProfileSaveStatus(isDirty ? "有未保存的更改" : "已保存", isDirty ? "dirty" : "saved");
  if (message) showProfileMessage(message);
  else if (!isDirty) showProfileMessage("");
}

export function setProfileSaving(isSaving) {
  for (const button of elements.coachProfileForm.querySelectorAll('[data-section-save]')) button.disabled = isSaving;
  setCoachProfileSaving(isSaving);
  if (isSaving) setProfileSaveStatus("保存中…", "saving");
  else renderCoachHeaderSave();
}

export function showProfileSaveFailure(message) {
  setCoachHeaderSaveFeedback("profile", "保存失败", "error", message);
  showProfileMessage(message, true);
}

