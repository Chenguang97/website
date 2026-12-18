import { h, renderInto, unmountFrom } from './react.js';
// Shared modal confirmation for irreversible actions (both roles). Built on
// demand so each page needs no extra markup; resolves true only when the
// person explicitly presses the confirm button. Escape, the cancel button and
// closing the dialog any other way resolve false.
let active = null;

export function openConfirmDialog({ title, message, cancelLabel = "取消", confirmLabel = "确认", danger = false, doc = document }) {
  active?.settle(false);
  const dialog = doc.createElement("dialog");
  dialog.className = "booking-dialog confirm-dialog";
  dialog.dataset.confirmDialog = "";
  const id = `confirmDialog${Date.now().toString(36)}`;
  dialog.setAttribute("aria-labelledby", `${id}Title`);
  dialog.setAttribute("aria-describedby", `${id}Message`);
  renderInto(dialog, h('form', { method: 'dialog' },
    h('h3', { id: `${id}Title` }, title), h('p', { id: `${id}Message` }, message),
    h('div', { className: 'dialog-actions' },
      h('button', { type: 'button', className: 'ghost-button', 'data-confirm-action': 'cancel' }, cancelLabel),
      h('button', { type: 'button', className: danger ? 'danger-button' : 'primary-button', 'data-confirm-action': 'confirm' }, confirmLabel))));
  const cancel = dialog.querySelector('[data-confirm-action="cancel"]');
  const confirm = dialog.querySelector('[data-confirm-action="confirm"]');

  const returnFocus = doc.activeElement;
  return new Promise((resolve) => {
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      if (active?.dialog === dialog) active = null;
      if (dialog.open) dialog.close();
      unmountFrom(dialog);
      dialog.remove();
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      resolve(result);
    };
    active = { dialog, settle };
    cancel.addEventListener("click", () => settle(false));
    confirm.addEventListener("click", () => settle(true));
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); settle(false); });
    dialog.addEventListener("close", () => settle(false));
    doc.body.append(dialog);
    dialog.showModal();
    // The safe choice keeps focus so Enter never ends a negotiation by accident.
    cancel.focus();
  });
}

// Ending a negotiation cannot be undone; both roles confirm it the same way.
export function confirmEndNegotiation({ title = "结束这次商议？", doc } = {}) {
  return openConfirmDialog({
    title,
    message: "结束后双方不能再回复或提出新方案。对话记录会保留在历史请求中，已有预约不受影响。",
    cancelLabel: "继续商议",
    confirmLabel: "确认结束",
    danger: true,
    doc,
  });
}
