export function isUndoShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || event.shiftKey) return false;
  const target = event.target;
  return !(target instanceof HTMLElement && (target.closest("input, textarea, select") || target.isContentEditable));
}
