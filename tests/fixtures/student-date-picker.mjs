import assert from 'node:assert/strict';

// Operate the actual shared calendar UI; no owner/test-global mutation shortcut.
export function stageStudentDate(document, value) {
  const trigger = document.querySelector('#studentDateTrigger');
  const popover = document.querySelector('#studentDatePopover');
  assert(trigger && popover, 'Student must expose its real shared date control.');
  if (popover.hidden) trigger.click();
  const [year, month] = value.split('-').map(Number);
  for (const [selector, chosen] of [['[data-date-year]', year], ['[data-date-month]', month - 1]]) {
    const menu = popover.querySelector(selector); menu.click();
    const list = document.getElementById(menu.getAttribute('aria-controls'));
    const option = list.querySelector(`[data-value="${chosen}"]`);
    assert(option && !option.disabled, `Enabled ${selector} option ${chosen} must exist.`); option.click();
  }
  const day = popover.querySelector(`[data-date="${value}"]`);
  assert(day && !day.disabled, `Date ${value} must be reachable.`); day.click();
  assert.equal(popover.querySelector('[data-date][aria-selected="true"]').dataset.date, value);
}
export function confirmStudentDate(document, value) {
  stageStudentDate(document, value);
  const popover = document.querySelector('#studentDatePopover'), confirm = popover.querySelector('[data-date-action="confirm"]');
  assert(confirm && !confirm.disabled); confirm.click();
  assert(popover.hidden, 'Only the real confirmation closes and applies the picked date.');
}
