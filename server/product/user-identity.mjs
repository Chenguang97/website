// One public identity allowlist. No auth/store/HTTP initialization dependencies.
export function publicUser(user) {
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role, coachId: user.coachId ?? null, status: user.status };
}

// Business DTOs historically omit missing fields and detach their JSON values.
// Keep that wire difference and field order explicit instead of policy flags.
export function userDto(user) {
  if (!user) return null;
  const identity = publicUser(user);
  return Object.fromEntries(["id", "name", "email", "role", "coachId", "status"]
    .filter(key => Object.hasOwn(user, key))
    .map(key => [key, JSON.parse(JSON.stringify(key === "coachId" ? user.coachId : identity[key]))]));
}
