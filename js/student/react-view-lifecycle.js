import { renderInto as renderRoot, unmountFrom as unmountRoot } from '../ui/react.js';

// Role-local presentation resources. The last React element is a render recipe,
// never a saved business profile. Native editor checkpoints bridge destroy/init
// on the SAME DOM; business drafts/commands continue to have their existing owners.
const views = new Map();
let suspended = false;
export function renderInto(container, element) {
  if (!container) return;
  views.set(container, { element });
  renderRoot(container, element);
}
export function unmountFrom(container) {
  if (!container) return;
  if (suspended) return false;
  unmountRoot(container);
  views.delete(container);
  return true;
}
export function suspendStudentViews() {
  if (suspended) return;
  suspended = true;
  const focused = [...views.keys()].map(node => node.ownerDocument.activeElement).find(node => node && [...views.keys()].some(container => container.contains(node)));
  for (const [container, view] of views) {
    view.controls = [...container.querySelectorAll('input,select,textarea')].map(field => ({ id: field.id, value: field.value, checked: field.checked,
      selected: field.tagName === 'SELECT' ? [...field.selectedOptions].map(option => option.value) : null,
      start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection }));
    // A select itself can be the root whose children are generated options.
    if (container.tagName === 'SELECT') view.selection = [...container.selectedOptions].map(option => option.value);
    // React releases its fiber/effect tree. Keep the actual detached nodes as
    // inert presentation until remount: no clone, markup parsing or second UI.
    const displayed = [...container.childNodes];
    unmountRoot(container);
    container.append(...displayed);
    if (view.selection) for (const option of container.options) option.selected = view.selection.includes(option.value);
  }
  if (focused?.isConnected) focused.focus({ preventScroll: true });
}
export function resumeStudentViews() {
  if (!suspended) return;
  suspended = false;
  for (const [container, view] of views) {
    if (!container.isConnected) { views.delete(container); continue; }
    renderRoot(container, view.element);
    if (view.selection) for (const option of container.options) option.selected = view.selection.includes(option.value);
    const fields = [...container.querySelectorAll('input,select,textarea')];
    for (const [index, saved] of (view.controls || []).entries()) {
      const field = saved.id ? fields.find(field => field.id === saved.id) : fields[index];
      if (!field) continue;
      if (saved.selected) for (const option of field.options) option.selected = saved.selected.includes(option.value);
      else { field.value = saved.value; field.checked = saved.checked; }
      if (saved.start !== null) field.setSelectionRange?.(saved.start, saved.end, saved.direction);
    }
    delete view.controls; delete view.selection;
  }
}
