import { React, createRoot, createPortal, flushSync } from "../ui/react.js";

const definitions = [
  ['basic', '个人资料', '姓名和联系方式用于预约联系；健康和安全备注仅自己可见。', [
    ['基本信息', ['studentAccountName', 'studentAccountEmail', 'studentAccountPhone']],
    ['监护与紧急联系', ['studentGuardianName', 'studentGuardianPhone', 'studentEmergencyRelationship', 'studentEmergencyName']],
    ['健康和安全 · 仅自己可见', ['studentSafetyNote']]]],
  ['skating', '滑冰资料', '帮教练提前了解你的水平和目标。', [
    ['水平', ['studentParticipantKind', 'studentSkatingLevel']],
    ['目标与备注', ['studentSkatingGoal', 'studentLongTermNote']]]],
  ['preferences', '偏好设置', '预约时会默认填好这些选项。', [
    ['课程', ['studentDefaultDuration', 'studentDefaultRink']],
    ['教练', ['studentDefaultCoach', 'studentAcceptOtherCoaches']]]]
];

// React owns navigation/read-only presentation. Existing native editors remain
// mounted: their feature controller alone owns drafts, commands and receipts.
export function initializeStudentAccountSections(form, { cancel } = {}) {
  const doc = form.ownerDocument;
  const panels = new Map(definitions.map(([key]) => [key, form.querySelector(`[data-account-section="${key}"]`)]));
  for (const panel of panels.values()) if (!['true', 'false'].includes(panel.dataset.editing)) panel.dataset.editing = 'false';
  const nav = form.querySelector('.account-sidebar');
  const originals = new Map([nav, ...[...panels.values()].flatMap(panel => [panel.querySelector('.account-section-heading'), panel.querySelector('[data-section-summary]')])].map(node => [node, [...node.childNodes]]));
  for (const node of originals.keys()) node.replaceChildren();
  const host = doc.createElement('div'); host.hidden = true; form.append(host);
  const root = createRoot(host);
  let selected = 'basic', destroyed = false;
  const starts = new Map();
  const nativeValue = field => field.type === 'checkbox' ? field.checked : field.value;
  function select(key) {
    selected = key;
    for (const [name, panel] of panels) panel.hidden = name !== key;
  }
  function edit(key, focus = false, fieldId) {
    select(key);
    const panel = panels.get(key);
    if (!cancel && panel.dataset.editing !== 'true') starts.set(key, [...panel.querySelectorAll('input,select,textarea')].map(field => [field, nativeValue(field)]));
    panel.dataset.editing = 'true'; refresh();
    if (focus) (fieldId ? doc.getElementById(fieldId) : panel.querySelector('input:not([disabled]),select:not([disabled]),textarea:not([disabled])'))?.focus();
  }
  function finish(key) { panels.get(key).dataset.editing = 'false'; starts.delete(key); refresh(); }
  function reveal(field, { focus = false } = {}) { const panel = field.closest('[data-account-section]'); if (panel) edit(panel.dataset.accountSection, focus, field.id); }
  function reportValidity(key) {
    const field = [...form.elements].find(field => (!key || field.closest('[data-account-section]')?.dataset.accountSection === key) && field.willValidate && !field.validity.valid);
    if (!field) return true;
    reveal(field, { focus: true }); field.reportValidity(); return false;
  }
  function View() {
    const name = doc.getElementById('studentAccountName').value || '';
    const initials = name.trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2) || '学生';
    return <>{createPortal(<><div className="account-student-avatar" data-account-initials aria-hidden="true">{initials}</div><strong data-account-identity-name>{name}</strong><span>学生</span><nav aria-label="资料分区">{definitions.map(([key, title]) => <button key={key} type="button" data-account-link={key} aria-controls={panels.get(key).id} aria-current={selected === key ? 'location' : undefined} onClick={() => { select(key); refresh(); }}>{title}</button>)}</nav></>, nav)}
      {definitions.map(([key, title, description, groups]) => {
        const panel = panels.get(key);
        return <React.Fragment key={key}>
          {createPortal(<><div><h3 id={`studentAccount${key}Heading`}>{title}</h3><p className="account-description">{description}</p></div><button type="button" className="ghost-button account-edit-button" data-section-edit onClick={() => edit(key, true)}>编辑</button></>, panel.querySelector('.account-section-heading'))}
          {createPortal(groups.map(([group, ids]) => <div className="account-read-group" key={group}><h4>{group}</h4>{ids.map(id => {
            const field = doc.getElementById(id);
            const label = field.closest('label');
            const title = [...label.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent.trim()).join(' ').trim();
            const value = field.tagName === 'SELECT' ? field.value ? field.selectedOptions[0]?.textContent : '' : field.value;
            const empty = value === '' || value == null;
            return <div className="account-value" key={id}><dt>{title}</dt><dd className={empty ? 'account-unset' : undefined}>{empty ? '未设置' : value}</dd>{empty && !field.disabled && field.tagName !== 'OUTPUT' && <button type="button" className="account-add" onClick={() => edit(key, true, id)} aria-label={`添加${title}`}>添加</button>}</div>;
          })}</div>), panel.querySelector('[data-section-summary]'))}
        </React.Fragment>;
      })}</>;
  }
  function refresh() {
    if (destroyed) return;
    flushSync(() => root.render(<View />));
  }
  function click(event) {
    const button = event.target.closest('[data-section-cancel]'); if (!button) return;
    const key = button.closest('[data-account-section]').dataset.accountSection;
    if (cancel) cancel(key); else for (const [field, value] of starts.get(key) || []) { if (field.type === 'checkbox') field.checked = value; else field.value = value; }
    finish(key); panels.get(key).querySelector('[data-section-edit]').focus();
  }
  function keydown(event) {
    if (event.defaultPrevented || event.key !== 'Enter' || event.target.tagName !== 'INPUT' || ['checkbox', 'radio', 'file'].includes(event.target.type)) return;
    const submit = event.target.closest('[data-account-section]')?.querySelector('[data-section-save]');
    if (submit && !submit.disabled) { event.preventDefault(); form.requestSubmit(submit); }
  }
  const invalid = event => reveal(event.target);
  form.addEventListener('click', click); form.addEventListener('keydown', keydown); form.addEventListener('invalid', invalid, true);
  form.classList.add('react-student-account');
  select(selected); refresh();
  return { edit, finish, refresh, reveal, reportValidity, destroy() {
    destroyed = true; root.unmount(); host.remove();
    form.removeEventListener('click', click); form.removeEventListener('keydown', keydown); form.removeEventListener('invalid', invalid, true);
    for (const [node, children] of originals) node.replaceChildren(...children);
    for (const panel of panels.values()) panel.hidden = false;
    form.classList.remove('react-student-account');
  } };
}
