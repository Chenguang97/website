import { createControlScope } from './control-lifecycle.js';

const views = new WeakMap();
const valueOf = field => field.type === 'checkbox' ? field.checked : field.value;

// Transient editing and read-only projection only. Native controls stay mounted;
// each feature continues to own its draft, validation and persistence.
export function initializeAccountSections(form, { values, cancel } = {}) {
  if (views.has(form)) return views.get(form);
  const scope = createControlScope();
  const panels = [...form.querySelectorAll('[data-account-section]')];
  const starts = new Map();
  const doc = form.ownerDocument;
  function refresh() {
    for (const panel of panels) {
      const summary = panel.querySelector('[data-section-summary]');
      const entries = values ? values(panel) : [...panel.querySelectorAll('label')].flatMap(label => {
        const field = label.querySelector('input,select,textarea,output');
        if (!field || field.disabled || panel.contains(label.closest('[hidden]'))) return [];
        let title = [...label.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent.trim()).join(' ');
        if (field.id === 'studentSafetyNote') title += ' · 仅自己可见';
        const value = field.tagName === 'SELECT' ? field.value ? field.selectedOptions[0]?.textContent : '' : field.type === 'checkbox' ? field.checked ? '是' : '否' : field.value;
        return [[title, value]];
      });
      summary.replaceChildren(...entries.map(([label, value]) => {
        const item = doc.createElement('div'); item.className = 'account-value';
        const term = doc.createElement('dt'); term.textContent = label;
        const description = doc.createElement('dd'); description.textContent = value === '' || value == null ? '未设置' : String(value);
        item.append(term, description); return item;
      }));
    }
    const source = form.querySelector('#studentAccountName');
    const name = form.querySelector('[data-account-identity-name]');
    if (source && name) name.textContent = source.value || source.textContent;
    const avatar = form.querySelector('[data-account-initials]');
    if (avatar && name) avatar.textContent = name.textContent.trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2) || '学生';
  }
  function edit(key, focus = false) {
    const panel = panels.find(panel => panel.dataset.accountSection === key);
    if (!panel) return;
    if (!cancel && panel.dataset.editing !== 'true') starts.set(key, [...panel.querySelectorAll('input,select,textarea')].map(field => [field, valueOf(field)]));
    panel.dataset.editing = 'true';
    if (focus) panel.querySelector('input:not([disabled]),textarea:not([disabled]),select:not([disabled])')?.focus();
  }
  function finish(key) {
    const panel = panels.find(panel => panel.dataset.accountSection === key);
    if (!panel) return;
    panel.dataset.editing = 'false'; starts.delete(key); refresh();
  }
  for (const panel of panels) {
    panel.hidden = false; panel.removeAttribute('role');
    if (!['true', 'false'].includes(panel.dataset.editing)) panel.dataset.editing = 'false';
  }
  scope.listen(form, 'click', event => {
    const button = event.target.closest('[data-section-edit],[data-section-cancel],[data-account-link],[data-section-edit-target]');
    if (!button || !form.contains(button)) return;
    if (button.dataset.sectionEditTarget) { edit(button.dataset.sectionEditTarget); return; }
    if (button.dataset.accountLink) {
      const panel = panels.find(panel => panel.dataset.accountSection === button.dataset.accountLink);
      for (const link of form.querySelectorAll('[data-account-link]')) {
        if (link === button) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
      }
      panel?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); panel?.focus({ preventScroll: true });
      return;
    }
    const panel = button.closest('[data-account-section]'), key = panel.dataset.accountSection;
    if (button.hasAttribute('data-section-edit')) edit(key, true);
    else {
      if (cancel) cancel(key);
      else for (const [field, value] of starts.get(key) || []) { if (field.type === 'checkbox') field.checked = value; else field.value = value; }
      finish(key); panel.querySelector('[data-section-edit]')?.focus();
    }
  });
  scope.listen(form, 'keydown', event => {
    if (event.defaultPrevented || event.key !== 'Enter' || event.target.tagName !== 'INPUT' || ['checkbox', 'radio', 'file'].includes(event.target.type)) return;
    // Inline Add editors have their own confirmation commands. Their Enter
    // must never fall through to an unrelated section's implicit form submit.
    if (event.target.closest('#customSpecialtyEditor,#lessonOptionEditor')) { event.preventDefault(); return; }
    const submit = event.target.closest('[data-account-section]')?.querySelector('[data-section-save]');
    if (!submit || submit.disabled) return;
    event.preventDefault(); form.requestSubmit(submit);
  });
  scope.listen(form, 'invalid', event => revealAccountField(event.target), true);
  const links = [...form.querySelectorAll('[data-account-link]')];
  if (links.length && !links.some(link => link.hasAttribute('aria-current'))) links[0].setAttribute('aria-current', 'location');
  const view = { edit, finish, refresh, destroy() { scope.destroy(); views.delete(form); } };
  views.set(form, view); refresh(); return view;
}
export function refreshAccountSections(form) { views.get(form)?.refresh(); }
export function finishAccountSection(form, key) { views.get(form)?.finish(key); }
export function revealAccountField(field, { focus = false } = {}) {
  const panel = field?.closest('[data-account-section]'), form = panel?.closest('form');
  if (!form) return;
  views.get(form)?.edit(panel.dataset.accountSection);
  for (let parent = field.parentElement; parent && parent !== panel; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
  panel.scrollIntoView?.({ block: 'nearest' });
  if (focus) field.focus();
}
export function reportAccountValidity(form, key) {
  const first = [...form.elements].find(field => (!key || field.closest('[data-account-section]')?.dataset.accountSection === key) && field.willValidate && !field.validity.valid);
  if (!first) return true;
  revealAccountField(first, { focus: true }); first.reportValidity(); return false;
}
