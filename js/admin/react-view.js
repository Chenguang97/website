import { h, renderInto, unmountFrom } from '../ui/react.js';
const owned = new Set();
export { h };
export function renderAdminView(host, element) {
  owned.add(host);
  renderInto(host, element);
}
export function clearAdminView(host) {
  if (owned.delete(host)) unmountFrom(host);
}
export function releaseAdminViews(root) {
  for (const host of owned) if (host === root || root.contains(host)) clearAdminView(host);
}
