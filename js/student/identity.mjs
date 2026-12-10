import { demoStudentIdentity } from '../core/demo-data.js';

// Presentation/demo identity only; never creates an authenticated session.
export function studentAccountIdentity({ user, service, fullAccess }) {
  if (user?.role === 'student') return user;
  return !service && fullAccess ? demoStudentIdentity : null;
}
