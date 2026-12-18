import { renderInto, unmountFrom } from '../../ui/react.js';
// Each overlay has its own React root; display:contents keeps its children in
// the existing calendar grid. The grid owner can replace cells independently.
const layers = new Map();
export function renderCalendarLayer(calendar, name, content) {
  let host = layers.get(name);
  if (host && host.parentNode !== calendar) { unmountFrom(host); host.remove(); host = null; }
  if (!host) {
    host = document.createElement('div');
    host.dataset.availabilityLayer = name;
    host.style.display = 'contents';
    calendar.append(host); layers.set(name, host);
  }
  renderInto(host, content);
}
export function disposeCalendarLayers() {
  for (const host of layers.values()) { unmountFrom(host); host.remove(); }
  layers.clear();
}
