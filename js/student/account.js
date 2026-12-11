import { initializeAccountTabs, reportAccountValidity } from '../ui/account-tabs.js';
import { readAccountAgeCategory } from '../domain/account-age.mjs';
import { selectStudentServiceElements } from "../dom/student-service-elements.js";
import { productClient } from '../service/runtime.js';
import { studentProjection } from './service-data.js';
import { studentCommands } from './remote-actions.js';
import { openStudentDialog } from './dialogs.js';

const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function put(object, path, value) {
  const parts = path.split('.'); let cursor = object;
  for (const part of parts.slice(0, -1)) cursor = cursor[part] ||= {};
  cursor[parts.at(-1)] = value;
}
let editing = null;
export function mountStudentAccount(scope, root = document) {
  const elements = selectStudentServiceElements(root);
  const form = elements.studentAccountForm;
  const tabs = initializeAccountTabs(form);
  scope.add(() => tabs.destroy());
  const fields = [...form.querySelectorAll('[data-student-profile]')].filter(field => field.dataset.studentProfile !== 'contact.name' && !['studentAccountName', 'studentAccountEmail'].includes(field.id));
  // Unavailable delivery preferences still project saved values, but never
  // participate in edits, dirty checks or patches. Their history stays intact.
  const editableFields = fields.filter(field => !field.disabled);
  const message = elements.studentAccountMessage;
  const email = elements.studentAccountEmail;
  const session = productClient.readSession();
  let active = true, version = -1, base = {}, draft = {}, passwordBusy = false;
  if (editing?.session === session) ({ version, base, draft } = editing);
  scope.add(() => { active = false; editing = { session, version, base, draft }; });
  const key = (field) => field.dataset.studentProfile;
  function flat(profile) { return Object.fromEntries(fields.map((field) => {
    const value = key(field) === 'ageCategory' ? readAccountAgeCategory(profile) : get(profile, key(field));
    return [key(field), field.type === 'checkbox' ? value === true : value === undefined || value === null ? '' : String(value)];
  })); }
  // Read native controls against the existing saved base. No event/checkpoint is
  // required: autofill/IME values are visible here without mutating draft/history.
  function hasUnsavedChanges() {
    return editableFields.some(field => (field.type === 'checkbox' ? field.checked : field.value) !== base[key(field)]);
  }
  function dirty() { return editableFields.some((field) => draft[key(field)] !== base[key(field)]); }
  function controls() {
    for (const field of fields) { if (field.type === 'checkbox') field.checked = draft[key(field)] === true; else field.value = draft[key(field)] ?? ''; }
    for (const id of ['studentGuardianName', 'studentGuardianPhone']) root.querySelector(`#${id}`).required = studentProjection()?.data.studentProfile?.participantKind === 'minor';
    form.dataset.dirty = String(dirty());
  }
  function captureNativeDraft() {
    for (const field of editableFields) draft[key(field)] = field.type === 'checkbox' ? field.checked : field.value;
  }
  function receive() {
    const identity = productClient.readSession()?.user;
    root.querySelector('#studentAccountName').value = identity?.name || '';
    email.value = identity?.email || '';
    const profile = studentProjection()?.data.studentProfile || { version: 0 };
    if (version === profile.version) return;
    if (version >= 0) captureNativeDraft();
    const next = flat(profile);
    for (const field of fields) { const path = key(field); if (version < 0 || draft[path] === base[path]) draft[path] = next[path]; }
    base = next; version = profile.version; controls();
  }
  // Saved references survive removal from the live catalog as explicit options;
  // selecting a new reference still requires a real server identity.
  const data = studentProjection()?.data || {};
  function catalog(id, entries, saved) {
    const select = root.querySelector(`#${id}`); select.replaceChildren(new Option('未设置', ''));
    for (const [value, label] of entries) select.add(new Option(label, value));
    if (saved && ![...select.options].some((option) => option.value === saved)) select.add(new Option('已保存（当前不可用）', saved));
  }
  catalog('studentDefaultCoach', Object.entries(data.coachProfiles || {}).map(([id, profile]) => [id, profile.name || '教练']), data.studentProfile?.preferences?.coachId);
  catalog('studentDefaultRink', (data.rinks || []).map((rink) => [rink.id, rink.name]), data.studentProfile?.preferences?.rinkId);
  const savedDuration = data.studentProfile?.preferences?.durationMinutes;
  const duration = elements.studentDefaultDuration;
  if (savedDuration && ![...duration.options].some((option) => option.value === String(savedDuration))) duration.add(new Option(`${savedDuration} 分钟（已保存）`, String(savedDuration)));
  receive(); controls();
  if (!session?.user) {
    for (const element of form.elements) element.disabled = true;
    message.textContent = '请先登录后保存本人资料。';
    return { receive, hasUnsavedChanges };
  }
  function updateDraft(event) {
    const field = event.target.closest('[data-student-profile]'); if (!editableFields.includes(field)) return;
    draft[key(field)] = field.type === 'checkbox' ? field.checked : field.value;
    // Updating required state must not rewrite another field's editing value.
    for (const id of ['studentGuardianName', 'studentGuardianPhone']) root.querySelector(`#${id}`).required = studentProjection()?.data.studentProfile?.participantKind === 'minor';
    form.dataset.dirty = String(dirty()); message.textContent = dirty() ? '有未保存的修改。' : '';
  }
  scope.listen(form, 'input', updateDraft);
  scope.listen(form, 'change', updateDraft);
  scope.listen(form, 'submit', (event) => {
    event.preventDefault(); if (!reportAccountValidity(form)) return;
    captureNativeDraft(); form.dataset.dirty = String(dirty());
    const patch = {};
    for (const field of editableFields) {
      const path = key(field); if (draft[path] === base[path]) continue;
      let value = draft[path];
      if (path === 'preferences.durationMinutes') value = value === '' ? null : Number(value);
      if (path === 'preferences.acceptOtherCoaches') value = value === '' ? null : value === 'true';
      put(patch, path, value);
    }
    if (!Object.keys(patch).length) { message.textContent = '没有需要保存的修改。'; return; }
    // Generic command freezes this exact payload synchronously. Later edits stay
    // in the independent draft; the receiver rebases field-by-field.
    void studentCommands.run('save-student-profile', { profileVersion: version, patch }, () => { if (active) { receive(); message.textContent = dirty() ? '已保存提交内容；之后的编辑尚未保存。' : '已保存账户资料。'; } });
  });
  const passwordDialog = elements.studentPasswordDialog, passwordForm = elements.studentPasswordForm, passwordMessage = elements.studentPasswordMessage;
  scope.listen(elements.studentPasswordOpen, 'click', () => { if (!studentCommands.read().blocked) openStudentDialog(passwordDialog); });
  scope.listen(passwordForm, 'submit', async (event) => {
    event.preventDefault(); if (passwordBusy || studentCommands.read().blocked || !passwordForm.reportValidity()) return;
    const payload = { currentPassword: elements.studentCurrentPassword.value, newPassword: elements.studentNewPassword.value };
    passwordBusy = true; passwordForm.querySelector('button[type="submit"]').disabled = true; passwordMessage.textContent = '正在修改…';
    const receipt = await productClient.changePassword(payload);
    if (!active) return;
    passwordBusy = false; passwordForm.querySelector('button[type="submit"]').disabled = false;
    if (!receipt.ok) { passwordMessage.textContent = receipt.message; return; }
    passwordForm.reset(); passwordMessage.textContent = '密码已更新，正在重新验证登录。'; location.reload();
  });
  return { receive, hasUnsavedChanges };
}
