import { h } from '../ui/react.js';
import { renderInto, unmountFrom } from './react-view-lifecycle.js';
import { studentAccountIdentity } from './identity.mjs';
import { studentHasFullAccess } from '../core/config.js';
import { initializeStudentAccountSections } from './account-view.generated.js';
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
  const sections = initializeStudentAccountSections(form, { cancel: cancelSection });
  scope.add(() => sections.destroy());
  const fields = [...form.querySelectorAll('[data-student-profile]')].filter(field => field.dataset.studentProfile !== 'contact.name' && !['studentAccountName', 'studentAccountEmail'].includes(field.id));
  // Unavailable delivery preferences still project saved values, but never
  // participate in edits, dirty checks or patches. Their history stays intact.
  const editableFields = fields.filter(field => !field.disabled);
  const optionHosts = new Map();
  scope.add(() => { for (const [node, original] of optionHosts) { if (unmountFrom(node) !== false) node.append(...original); } });
  function options(select, entries) { const value = select.value; if (!optionHosts.has(select)) optionHosts.set(select, [...select.childNodes]); renderInto(select, entries.map(([value, label]) => h('option', { key: value, value }, label))); select.value = value; }
  const message = elements.studentAccountMessage;
  const email = elements.studentAccountEmail;
  const session = productClient.readSession();
  let active = true, version = -1, base = {}, draft = {}, publication = null, passwordBusy = false;
  if (editing?.session === session) ({ version, base, draft, publication = null } = editing);
  scope.add(() => { captureNativeDraft(); active = false; editing = { session, version, base, draft, publication }; });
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
  function cancelSection(section) {
    for (const field of editableFields.filter(field => field.closest('[data-account-section]').dataset.accountSection === section)) {
      draft[key(field)] = base[key(field)];
      // Cancel discards this section's local input. It does not revoke an
      // in-flight command; later typing is compared with this explicit reset.
      if (publication) publication.nativeBasis[key(field)] = base[key(field)];
      if (field.type === 'checkbox') field.checked = draft[key(field)] === true; else field.value = draft[key(field)] ?? '';
    }
    form.dataset.dirty = String(hasUnsavedChanges()); renderInto(message, hasUnsavedChanges() ? '有未保存的修改。' : '');
  }
  // Say which preferred durations no coach currently sells, so an ignored preference is not a mystery.
  function durationOptions() {
    const select = root.querySelector('#studentDefaultDuration'); if (!select) return;
    const offered = new Set(Object.values(studentProjection()?.data.coachProfiles || {}).flatMap(profile => (profile?.lessonOptions || []).map(lesson => Number(lesson.duration))));
    if (!offered.size) return;
    options(select, [...select.options].map(option => [option.value, option.value ? `${option.value} 分钟${offered.has(Number(option.value)) ? '' : '（目前没有教练提供）'}` : option.textContent]));
  }
  function controls() {
    durationOptions();
    for (const field of fields) { if (field.type === 'checkbox') field.checked = draft[key(field)] === true; else field.value = draft[key(field)] ?? ''; }
    for (const id of ['studentGuardianName', 'studentGuardianPhone']) root.querySelector(`#${id}`).required = studentProjection()?.data.studentProfile?.participantKind === 'minor';
    form.dataset.dirty = String(dirty());
    sections.refresh();
  }
  function captureNativeDraft() {
    for (const field of editableFields) draft[key(field)] = field.type === 'checkbox' ? field.checked : field.value;
  }
  // This feature owns the account status root. Command notices enter through
  // the same renderer as local validation/success; native text writes would
  // bypass React's previous-child comparison on repeated identical saves.
  function receiveCommandFeedback(state) {
    if (active && state.last?.operation?.command.type === 'save-student-profile') renderInto(message, state.message);
  }
  function syncCommandState(state = studentCommands.read()) {
    const disabled = productClient.readSession()?.user?.role !== 'student' || state.blocked || productClient.readContext().reloadRequired;
    for (const button of form.querySelectorAll('[data-section-save]')) button.disabled = disabled;
  }
  function receive() {
    syncCommandState();
    const identity = productClient.readSession()?.user;
    root.querySelector('#studentAccountName').value = identity?.name || '';
    email.value = identity?.email || '';
    sections.refresh();
    const profile = studentProjection()?.data.studentProfile || { version: 0 };
    const commandState = studentCommands.read();
    const receipt = commandState.confirmed;
    const acknowledged = publication && receipt !== publication.previousReceipt
      && receipt?.operation?.command.type === 'save-student-profile'
      && JSON.stringify(receipt.operation.command.payload) === publication.signature;
    if (version === profile.version && !acknowledged) {
      if (!commandState.blocked) publication = null;
      return;
    }
    if (version >= 0) captureNativeDraft();
    const next = flat(profile);
    // Compare with the submitted native checkpoint, not just the old saved
    // base: returning 60 -> old30 while waiting is still a later edit.
    const later = path => publication && draft[path] !== publication.nativeBasis[path];
    if (acknowledged) {
      publication.unchangedAtAck = publication.sectionPaths.every(path => !later(path));
      publication.acknowledged = true;
    }
    for (const field of fields) {
      const path = key(field);
      if (version < 0 || !later(path) && (acknowledged && publication.writePaths.includes(path) || draft[path] === base[path])) draft[path] = next[path];
    }
    base = next; version = profile.version;
    if (acknowledged || !commandState.blocked) publication = null;
    controls();
  }
  // Saved references survive removal from the live catalog as explicit options;
  // selecting a new reference still requires a real server identity.
  const data = studentProjection()?.data || {};
  function catalog(id, entries, saved) {
    const select = root.querySelector(`#${id}`);
    const choices = [['', '未设置'], ...entries];
    if (saved && !choices.some(([value]) => value === saved)) choices.push([saved, '已保存（当前不可用）']);
    options(select, choices);
  }
  catalog('studentDefaultCoach', Object.entries(data.coachProfiles || {}).map(([id, profile]) => [id, profile.name || '教练']), data.studentProfile?.preferences?.coachId);
  catalog('studentDefaultRink', (data.rinks || []).map((rink) => [rink.id, rink.name]), data.studentProfile?.preferences?.rinkId);
  const savedDuration = data.studentProfile?.preferences?.durationMinutes;
  const duration = elements.studentDefaultDuration;
  if (savedDuration && ![...duration.options].some((option) => option.value === String(savedDuration))) options(duration, [...[...duration.options].map(option => [option.value, option.textContent]), [String(savedDuration), `${savedDuration} 分钟（已保存）`]]);
  receive(); controls();
  if (!session?.user) {
    for (const element of form.elements) element.disabled = true;
    renderInto(message, '请先登录后保存本人资料。');
    return { receive, hasUnsavedChanges, syncCommandState, receiveCommandFeedback };
  }
  function updateDraft(event) {
    const field = event.target.closest('[data-student-profile]'); if (!editableFields.includes(field)) return;
    draft[key(field)] = field.type === 'checkbox' ? field.checked : field.value;
    // Updating required state must not rewrite another field's editing value.
    for (const id of ['studentGuardianName', 'studentGuardianPhone']) root.querySelector(`#${id}`).required = studentProjection()?.data.studentProfile?.participantKind === 'minor';
    form.dataset.dirty = String(dirty()); renderInto(message, dirty() ? '有未保存的修改。' : '');
  }
  scope.listen(form, 'input', updateDraft);
  scope.listen(form, 'input', event => { if (event.target.type === 'tel') event.target.setCustomValidity(''); });
  scope.listen(form, 'change', updateDraft);
  scope.listen(form, 'submit', (event) => {
    event.preventDefault();
    const section = event.submitter?.dataset.sectionSave;
    // Check only phone numbers the student changed, so an old saved value never blocks other edits.
    for (const field of form.querySelectorAll('input[type="tel"][data-student-profile]')) {
      const value = field.value.trim();
      field.setCustomValidity(value && field.value !== (base[key(field)] ?? '') && !/^[0-9+().\-\s]{7,30}$/.test(value) ? '请输入有效电话号码（至少 7 位数字，可含 + - ( ) 和空格）。' : '');
    }
    if (studentCommands.read().blocked || !sections.reportValidity(section)) return;
    const savedProfile = studentProjection()?.data.studentProfile;
    if (section && section !== 'basic' && savedProfile?.participantKind === 'minor') {
      const present = value => typeof value === 'string' && value.trim().length > 0;
      const missing = !present(savedProfile.guardian?.name) ? elements.studentGuardianName : !present(savedProfile.guardian?.phone) ? elements.studentGuardianPhone : null;
      if (missing) {
        sections.reveal(missing, { focus: true });
        renderInto(message, '请先在个人资料中保存监护人姓名和电话。'); return;
      }
    }
    captureNativeDraft(); form.dataset.dirty = String(dirty());
    const patch = {};
    const submitted = editableFields.filter(field => !section || field.closest('[data-account-section]').dataset.accountSection === section);
    const writePaths = [];
    for (const field of submitted) {
      const path = key(field); if (draft[path] === base[path]) continue;
      writePaths.push(path);
      let value = draft[path];
      if (path === 'preferences.durationMinutes') value = value === '' ? null : Number(value);
      if (path === 'preferences.acceptOtherCoaches') value = value === '' ? null : value === 'true';
      put(patch, path, value);
    }
    if (!Object.keys(patch).length) { renderInto(message, '没有需要保存的修改。'); if (section) sections.finish(section); return; }
    const payload = { profileVersion: version, patch };
    // Receipt metadata belongs to this existing draft, survives remount/unknown
    // same-key confirmation, and is never another editable or saved profile.
    const submittedEdit = publication = { signature: JSON.stringify(payload),
      previousReceipt: studentCommands.read().confirmed, nativeBasis: { ...draft },
      sectionPaths: submitted.map(key), writePaths, acknowledged: false, unchangedAtAck: false };
    void studentCommands.run('save-student-profile', payload, () => {
      if (!active) return;
      receive();
      if (submittedEdit.acknowledged && submittedEdit.unchangedAtAck && section) sections.finish(section); else sections.refresh();
      form.dataset.dirty = String(hasUnsavedChanges());
      renderInto(message, hasUnsavedChanges() ? '已保存提交内容；其他修改尚未保存。' : '已保存账户资料。');
    }).finally(() => { if (active) syncCommandState(); });
    syncCommandState();
  });
  const passwordDialog = elements.studentPasswordDialog, passwordForm = elements.studentPasswordForm, passwordMessage = elements.studentPasswordMessage;
  scope.listen(elements.studentPasswordOpen, 'click', () => { if (!studentCommands.read().blocked) openStudentDialog(passwordDialog); });
  scope.listen(passwordForm, 'submit', async (event) => {
    event.preventDefault(); if (passwordBusy || studentCommands.read().blocked || !passwordForm.reportValidity()) return;
    const payload = { currentPassword: elements.studentCurrentPassword.value, newPassword: elements.studentNewPassword.value };
    passwordBusy = true; passwordForm.querySelector('button[type="submit"]').disabled = true; renderInto(passwordMessage, '正在修改…');
    const receipt = await productClient.changePassword(payload);
    if (!active) return;
    passwordBusy = false; passwordForm.querySelector('button[type="submit"]').disabled = false;
    if (!receipt.ok) { renderInto(passwordMessage, receipt.message); return; }
    passwordForm.reset(); renderInto(passwordMessage, '密码已更新，正在重新验证登录。'); location.reload();
  });
  return { receive, hasUnsavedChanges, syncCommandState, receiveCommandFeedback };
}

// Static preview has an explicit demo identity, but no saved student profile or
// account write service. Do not invent contact/skating/preferences from mockups.
export function mountDemoStudentAccount(scope, root = document) {
  const form = root.getElementById('studentAccountForm');
  if (!form) return;
  const identity = studentAccountIdentity({ service: false, fullAccess: studentHasFullAccess });
  root.getElementById('studentAccountName').value = identity?.name || '';
  root.getElementById('studentAccountEmail').value = identity?.email || '';
  const sections = initializeStudentAccountSections(form);
  scope.add(() => sections.destroy());
  root.getElementById('studentPasswordOpen').disabled = true;
  scope.listen(form, 'submit', event => {
    event.preventDefault();
    renderInto(root.getElementById('studentAccountMessage'), '本地演示不保存账户资料，请登录后保存。');
  });
}
