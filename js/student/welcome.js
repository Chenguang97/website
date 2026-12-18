import { renderInto } from './react-view-lifecycle.js';
import { formatLocalWelcome } from '../ui/local-welcome.js';
import { studentAccountIdentity } from './identity.mjs';

// Read only the authenticated identity or the shared explicit demo identity.
export function studentWelcomeView({ user, service, fullAccess, hour = new Date().getHours() }) {
  const identity = studentAccountIdentity({ user, service, fullAccess });
  const name = identity?.name?.trim() || identity?.email?.trim() || '';
  return {
    title: formatLocalWelcome(name, hour),
    mode: service ? (name ? '' : '公开课表') : (fullAccess ? '本地演示' : '公开课表 · 本地演示'),
  };
}
export function renderStudentWelcome(elements, model) {
  renderInto(elements.studentHeading, model.title);
  renderInto(elements.studentWelcomeMode, model.mode);
  elements.studentWelcomeMode.hidden = !model.mode;
}
