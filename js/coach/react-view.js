import { renderInto, unmountFrom } from '../ui/react.js';
// Track roots owned by the coach workspace lifecycle, without owning domain state.
const containers = new Set();
export function renderCoachView(container, element) {
  // Read-only leaf projections can be modified outside React (autofill tools,
  // extensions or DOM consumers). An unchanged virtual value must still repair
  // the authoritative identity/status text on explicit projection.
  if ((typeof element === 'string' || typeof element === 'number') && container.textContent !== String(element)) unmountFrom(container);
  containers.add(container);
  renderInto(container, element);
}
export function disposeCoachViews() {
  for (const container of containers) unmountFrom(container);
  containers.clear();
}
