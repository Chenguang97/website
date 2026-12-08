// Transient calendar UI only. Business drafts and history stay in core/state.
let selection = null;
let clipboard = null;
let pasteTarget = null;
export function getOpenSelection() { return selection; }
export function setOpenSelection(value) { selection = value; }
export function getOpenClipboard() { return clipboard; }
export function setOpenClipboard(value) { clipboard = value; }
export function getOpenPasteTarget() { return pasteTarget; }
export function setOpenPasteTarget(target) {
  pasteTarget = target ? {
    kind: target.kind, date: target.date,
    minutes: target.kind === 'day' ? 0 : target.minutes,
    duration: target.duration || 30,
  } : null;
}
export function openSelectionRanges(selected = selection) {
  if (!selected) return [];
  return selected.selections || [{ date: selected.date, start: selected.start, end: selected.end }];
}
