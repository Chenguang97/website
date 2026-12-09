// Presentation only: identity comes from the actual session, never an account draft.
export function studentWelcomeView({ user, service, fullAccess }) {
  const name = service && user?.role === 'student' ? (user.name?.trim() || user.email?.trim()) : '';
  return {
    title: name ? `Welcome, ${name}!` : 'Welcome!',
    mode: service ? (name ? '' : '公开课表') : (fullAccess ? '本地演示' : '公开课表 · 本地演示'),
  };
}
export function renderStudentWelcome(elements, model) {
  elements.studentHeading.textContent = model.title;
  elements.studentWelcomeMode.textContent = model.mode;
  elements.studentWelcomeMode.hidden = !model.mode;
}
