import {
  readProfileState,
  readAvailabilityChanges,
} from "../core/state.js";
import { saveAvailabilityChanges } from "./availability/actions.js";
import { coachElements as elements } from "../dom/coach-elements.js";
import { openConfirmDialog } from "../ui/confirm-dialog.js";

export async function previewCoachSavedProfile(event) {
  if (!readProfileState().dirty && !readAvailabilityChanges().dirty) return;
  const link = event.currentTarget;
  event.preventDefault();
  const confirmed = await openConfirmDialog({
    title: "预览已保存版本？",
    message: "预览将显示已保存版本，不包含当前未保存修改。是否继续预览？选择取消返回编辑。",
    cancelLabel: "返回编辑",
    confirmLabel: "继续预览",
  });
  // Pressing the confirm button is itself a click, so opening the tab is allowed.
  if (confirmed) link.ownerDocument.defaultView.open(link.href, link.target || "_self", "noopener");
}

export function saveCoachHeaderChanges() {
  if (document.documentElement.dataset.activeCoachPanel === "profilePanel") {
    if (readProfileState().dirty) elements.coachProfileForm.requestSubmit();
  } else if (readAvailabilityChanges().dirty) {
    saveAvailabilityChanges();
  }
}
