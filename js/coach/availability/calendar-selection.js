// Only transient selection and the in-app clipboard live here; availability stays in core/state.
let selection = null;
let clipboard = null;
let pasteTarget = null;
export function getOpenSelection() { return selection; }
export function setOpenSelection(value) { selection = value; }
export function getOpenClipboard() { return clipboard; }
export function copyOpenRanges(ranges, kind, envelope = null) {
  clipboard = { kind, start: envelope?.start || ranges[0]?.start, end: envelope?.end || ranges.at(-1)?.end, ranges: ranges.map(({ start, end, location }) => ({ start, end, location })) };
}

// The clicked destination differs from a whole-block selection's start time.
export function getOpenPasteTarget() { return pasteTarget; }
export function setOpenPasteTarget(target) { pasteTarget = target ? { kind: target.kind, date: target.date, ...(target.kind === 'cell' ? { minutes: target.minutes } : {}) } : null; }
