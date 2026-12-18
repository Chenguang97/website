import { unmountFrom } from './react-view-lifecycle.js';
import { studentWelcomeView, renderStudentWelcome } from './welcome.js';
import { mountLocalWelcome } from '../ui/local-welcome.js';
import { productClient } from '../service/runtime.js';
import { isStudentService } from './service-data.js';
import { studentHasFullAccess } from '../core/config.js';
import { studentElements as elements } from '../dom/student-elements.js';

export function refreshStudentWelcome(hour = new elements.studentHeading.ownerDocument.defaultView.Date().getHours()) {
  renderStudentWelcome(elements, studentWelcomeView({ user: productClient.readSession()?.user,
    service: isStudentService(), fullAccess: studentHasFullAccess, hour }));
}
export function initializeStudentWelcome() {
  const controller = mountLocalWelcome(elements.studentHeading, refreshStudentWelcome);
  return { destroy() { controller.destroy(); unmountFrom(elements.studentHeading); unmountFrom(elements.studentWelcomeMode); } };
}
