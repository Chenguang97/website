import { renderCoachView } from '../react-view.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { readProfileEdit, selectProfilePhoto } from "./draft.js";
import { loadProfilePhoto } from "./image.js";
import { setCoachPhotoDialogPreview, setCoachPhotoPreview } from "./render.js";
import { refreshProfileFeedback } from "./status.js";

const controllers = new WeakMap();
let defaultController = null;

// One live owner per dialog. The app owns event bindings and registers destroy()
// in its scope. Reinitialization after destroy creates a fresh, isolated owner.
export function initializeCoachPhotoController() {
  const dialog = elements.coachPhotoDialog;
  const existing = controllers.get(dialog);
  if (existing) return existing;
  const browser = dialog.ownerDocument.defaultView;
  let active = true, candidateUrl = "", returnFocus = null, ownsDialog = false;
  let generation = 0, currentRequest = null;
  const focusTimers = new Set();
  function invalidateSelection() {
    generation++;
    const request = currentRequest;
    currentRequest = null;
    // Invalidate before abort: it may synchronously settle reader/image work.
    request?.cancellation.abort();
    for (const timer of focusTimers) browser.clearTimeout(timer);
    focusTimers.clear();
  }
  function showMessage(message, isError = false) {
    renderCoachView(elements.photoMessage, message);
    elements.photoMessage.style.color = isError ? "var(--red)" : "var(--green)";
  }
  function reset() {
    candidateUrl = "";
    elements.coachPhotoFile.value = "";
    elements.chooseCoachPhoto.disabled = false;
    renderCoachView(elements.chooseCoachPhoto, "选择照片");
    elements.confirmCoachPhoto.disabled = true;
    showMessage("");
    setCoachPhotoDialogPreview(readProfileEdit().photoUrl || "");
  }
  const controller = {
    openCoachPhotoDialog(event) {
      if (!active) return;
      invalidateSelection();
      returnFocus = event.currentTarget;
      reset();
      ownsDialog = true;
      dialog.showModal();
      elements.chooseCoachPhoto.focus();
    },
    closeCoachPhotoDialog() {
      if (!active) return;
      invalidateSelection();
      reset();
      ownsDialog = false;
      dialog.close();
      returnFocus?.focus();
    },
    handleCoachPhotoDialogCancel() {
      if (!active) return;
      invalidateSelection();
      reset();
      ownsDialog = false;
      const cancelledGeneration = generation, target = returnFocus;
      const timer = browser.setTimeout(() => {
        focusTimers.delete(timer);
        if (active && generation === cancelledGeneration && !ownsDialog) target?.focus();
      }, 0);
      focusTimers.add(timer);
    },
    async handleCoachPhotoFileChange() {
      if (!active || !ownsDialog || !dialog.open) return;
      invalidateSelection();
      candidateUrl = "";
      elements.confirmCoachPhoto.disabled = true;
      elements.chooseCoachPhoto.disabled = true;
      renderCoachView(elements.chooseCoachPhoto, "处理中…");
      showMessage("");
      const request = { generation, cancellation: new browser.AbortController() };
      currentRequest = request;
      const result = await loadProfilePhoto(elements.coachPhotoFile.files?.[0], {
        createFileReader: () => new browser.FileReader(), createImage: () => new browser.Image(),
        createCanvas: () => dialog.ownerDocument.createElement("canvas"),
      }, { signal: request.cancellation.signal });
      if (!active || currentRequest !== request || generation !== request.generation || !ownsDialog || !dialog.open) return;
      currentRequest = null;
      if (!result.ok && result.message) showMessage(result.message, true);
      if (result.clearFile) elements.coachPhotoFile.value = "";
      elements.chooseCoachPhoto.disabled = false;
      if (!result.ok) {
        renderCoachView(elements.chooseCoachPhoto, "选择照片");
        setCoachPhotoDialogPreview(readProfileEdit().photoUrl || "");
        return;
      }
      renderCoachView(elements.chooseCoachPhoto, "重新选择");
      candidateUrl = result.photoUrl;
      setCoachPhotoDialogPreview(candidateUrl || readProfileEdit().photoUrl || "");
      elements.confirmCoachPhoto.disabled = !candidateUrl;
    },
    confirmCoachPhoto() {
      if (!active || !ownsDialog || !dialog.open || !candidateUrl) return;
      invalidateSelection();
      selectProfilePhoto(candidateUrl);
      setCoachPhotoPreview(candidateUrl);
      refreshProfileFeedback("有未保存的头像更改。");
      candidateUrl = "";
      ownsDialog = false;
      dialog.close();
      returnFocus?.focus();
    },
    destroy() {
      if (!active) return;
      active = false;
      invalidateSelection();
      dialog.removeEventListener("close", handleNativeClose);
      candidateUrl = "";
      returnFocus = null;
      if (ownsDialog && dialog.open) dialog.close();
      ownsDialog = false;
      controllers.delete(dialog);
    },
  };
  function handleNativeClose() {
    // A queued close from an older dialog session must not cancel a reopened B.
    if (!active || !ownsDialog || dialog.open) return;
    invalidateSelection();
    reset();
    ownsDialog = false;
  }
  dialog.addEventListener("close", handleNativeClose);
  controllers.set(dialog, controller);
  defaultController = controller;
  return controller;
}

// Stable app event facade. Once disposed it stays inert until explicit app init;
// pending work always retains its original controller, never a newly mounted owner.
function currentController() { return defaultController || initializeCoachPhotoController(); }
export function openCoachPhotoDialog(event) { return currentController().openCoachPhotoDialog(event); }
export function closeCoachPhotoDialog() { return currentController().closeCoachPhotoDialog(); }
export function handleCoachPhotoDialogCancel() { return currentController().handleCoachPhotoDialogCancel(); }
export function handleCoachPhotoFileChange() { return currentController().handleCoachPhotoFileChange(); }
export function confirmCoachPhoto() { return currentController().confirmCoachPhoto(); }
