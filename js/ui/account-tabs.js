import { createControlScope } from './control-lifecycle.js';
import { createLiquidSwitchMotion } from './liquid-switch-motion.js';

function selectSection(form, key) {
  const buttons = [...form.querySelectorAll('[data-account-tab]')];
  const selected = buttons.find(button => button.dataset.accountTab === key);
  if (!selected) return null;
  for (const button of buttons) {
    const active = button === selected;
    button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
  }
  for (const panel of form.querySelectorAll('[data-account-section]')) panel.hidden = panel.dataset.accountSection !== key;
  return selected;
}

export function revealAccountField(field, { focus = false } = {}) {
  const panel = field?.closest('[data-account-section]');
  const form = panel?.closest('form');
  if (!form) return;
  selectSection(form, panel.dataset.accountSection);
  for (let parent = field.parentElement; parent && parent !== panel; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') parent.open = true;
  }
  if (focus) field.focus();
}

export function reportAccountValidity(form) {
  const first = [...form.elements].find(field => field.willValidate && !field.validity.valid);
  if (!first) return true;
  revealAccountField(first, { focus: true });
  first.reportValidity(); return false;
}

// Only transient section selection is owned here. Native inputs remain mounted,
// with one feature draft and one submit path across all sections.
export function initializeAccountTabs(form) {
  const scope = createControlScope();
  const buttons = [...form.querySelectorAll('[data-account-tab]')];
  const initial = buttons.find(button => button.getAttribute('aria-selected') === 'true') || buttons[0];
  if (initial) selectSection(form, initial.dataset.accountTab);
  const view = form.ownerDocument.defaultView;
  const motion = typeof view?.requestAnimationFrame === 'function' && typeof view?.cancelAnimationFrame === 'function' ? createLiquidSwitchMotion(buttons, {
    id: `${form.id}-account-sections`, className: 'account-section-liquid',
    selectedAttribute: 'aria-selected', dynamicLayout: true,
  }) : null;
  if (motion) scope.add(() => motion.destroy());
  function select(key, { focus = false } = {}) {
    const button = selectSection(form, key); if (!button) return;
    motion?.animate(button); if (focus) button.focus();
  }
  scope.listen(form, 'click', event => {
    const button = event.target.closest('[data-account-tab]');
    if (buttons.includes(button)) select(button.dataset.accountTab);
  });
  scope.listen(form, 'keydown', event => {
    const index = buttons.indexOf(event.target); if (index < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : event.key === 'ArrowRight' ? (index + 1) % buttons.length : event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length : -1;
    if (next < 0) return;
    event.preventDefault(); select(buttons[next].dataset.accountTab, { focus: true });
  });
  let invalidCycle = false;
  scope.listen(form, 'invalid', event => {
    // Native submission fires invalid for every failing control in one task.
    // Reveal the first error only, so later panels cannot hide its focus target.
    if (invalidCycle) return;
    invalidCycle = true; queueMicrotask(() => { invalidCycle = false; });
    revealAccountField(event.target);
  }, true);
  return { select, reveal: revealAccountField, destroy() { scope.destroy(); } };
}
