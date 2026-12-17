import { servesAsCoach } from "./user-identity.mjs";
import { copy, fail, keys, signature } from './business-values.mjs';

// Private account data, separate from auth identity and booking contact snapshots.
const fields = {
  contact: ['name', 'phone', 'preferredChannel'],
  skating: ['level', 'goal', 'longTermNote'],
  preferences: ['durationMinutes', 'rinkId', 'coachId', 'acceptOtherCoaches'],
  guardian: ['name', 'phone'], emergencyContact: ['name', 'relationship'],
  notifications: ['bookingReminder', 'bookingChanges', 'waitlist', 'marketing'],
};
const enumValues = {
  ageCategory: ['', 'kids-teens', 'adults'], participantKind: ['', 'adult', 'minor'], preferredChannel: ['', 'sms', 'email'],
  level: ['', 'beginner', 'basic', 'freestyle', 'competition'],
  goal: ['', 'basics', 'jumps', 'spins', 'dance', 'competition'],
};
export function privateStudentProfile(data, actor) {
  if (actor?.role !== 'student') return undefined;
  const profiles = data.studentProfiles;
  return copy(profiles && Object.hasOwn(profiles, actor.id) ? profiles[actor.id] : { version: 0 });
}
function valueFor(field, value) {
  if (field === 'acceptOtherCoaches' && value === null) return null;
  if (['acceptOtherCoaches', 'bookingReminder', 'bookingChanges', 'waitlist', 'marketing'].includes(field)) {
    if (typeof value !== 'boolean') fail('student-profile-invalid', '通知与偏好须为明确选择。');
    return value;
  }
  if (field === 'durationMinutes') {
    if (value !== null && (!Number.isInteger(value) || value <= 0 || value > 1440)) fail('student-profile-invalid', '默认课程分钟数无效。');
    return value;
  }
  if (value === null) value = '';
  const max = ['longTermNote', 'safetyNote'].includes(field) ? 2000 : field === 'phone' ? 80 : 200;
  if (typeof value !== 'string' || value.length > max) fail('student-profile-invalid', '资料格式无效或过长。');
  const clean = value.trim();
  if (enumValues[field] && !enumValues[field].includes(clean)) fail('student-profile-invalid', '请选择有效的资料选项。');
  return clean;
}
export function saveStudentProfile(ctx, payload) {
  if (ctx.actor.role !== 'student') fail('forbidden', '只能保存本人的学生资料。', 403);
  keys(payload, ['profileVersion', 'patch']);
  keys(payload.patch, [...Object.keys(fields), 'participantKind', 'ageCategory', 'safetyNote']);
  const current = privateStudentProfile(ctx.data, ctx.actor);
  if (!Number.isSafeInteger(payload.profileVersion) || payload.profileVersion !== current.version) fail('student-profile-conflict', '资料已有更新，请同步并检查保留的草稿。', 409);
  const contact = payload.patch.contact;
  if (contact && Object.hasOwn(contact, 'name')) {
    const previous = current.contact || {};
    const unchanged = Object.hasOwn(previous, 'name') && signature(previous.name) === signature(contact.name);
    const initialIdentity = !Object.hasOwn(previous, 'name') && contact.name === ctx.actor.name;
    if (!unchanged && !initialIdentity) fail('account-identity-readonly', '注册姓名不能通过账户资料修改。', 403);
  }
  const next = { ...current };
  for (const [section, patch] of Object.entries(payload.patch)) {
    if (fields[section]) {
      keys(patch, fields[section]);
      next[section] = { ...current[section], ...Object.fromEntries(Object.entries(patch).map(([field, value]) => [field, section === 'contact' && field === 'name' ? copy(Object.hasOwn(current.contact || {}, 'name') ? current.contact.name : ctx.actor.name) : valueFor(field, value)])) };
    } else next[section] = valueFor(section, patch);
  }
  const preferences = next.preferences || {};
  if (preferences.rinkId && preferences.rinkId !== current.preferences?.rinkId && !ctx.data.rinks.some((rink) => rink.id === preferences.rinkId && rink.active !== false)) fail('student-profile-invalid', '常用冰场不可用，请重新选择。');
  if (preferences.coachId && preferences.coachId !== current.preferences?.coachId && !ctx.store.listUsers().some((user) => servesAsCoach(user, preferences.coachId))) fail('student-profile-invalid', '常约教练不可用，请重新选择。');
  if (next.participantKind === 'minor' && (!next.guardian?.name || !next.guardian?.phone)) fail('student-profile-invalid', '选择未成年人时请填写监护人姓名与电话。');
  next.version = current.version + 1;
  next.updatedAt = ctx.now.toISOString();
  // No auth writes, booking edits, public sharing or delivery side effects.
  ctx.data.studentProfiles = { ...ctx.data.studentProfiles, [ctx.actor.id]: next };
  return { profileVersion: next.version, externalNotification: false };
}
