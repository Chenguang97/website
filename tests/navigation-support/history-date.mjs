import assert from 'node:assert/strict';

// Exercise the shared picker through the actual My Bookings entry, not state ports.
export function confirmHistoryDate(document, value) {
  const trigger = document.querySelector('#studentHistoryDateTrigger');
  const popover = document.querySelector('#studentHistoryDatePopover');
  assert(trigger && popover, 'My Bookings has its shared date title/picker.');
  if (popover.hidden) trigger.click();
  const [year, month] = value.split('-').map(Number);
  for (const [selector, chosen] of [['[data-date-year]', year], ['[data-date-month]', month - 1]]) {
    const control = popover.querySelector(selector);
    assert(control); control.click();
    const list = document.getElementById(control.getAttribute('aria-controls'));
    const option = list.querySelector(`[data-value="${chosen}"]`);
    assert(option && !option.disabled && option.getAttribute('aria-disabled') !== 'true', `Reachable ${selector}: ${chosen}`);
    option.click();
  }
  const day = popover.querySelector(`[data-date="${value}"]`);
  assert(day && !day.disabled, `Reachable history date ${value}`); day.click();
  assert.equal(popover.querySelector('[data-date][aria-selected="true"]').dataset.date, value);
  const confirm = popover.querySelector('[data-date-action="confirm"]');
  assert(confirm && !confirm.disabled); confirm.click();
  assert(popover.hidden, 'The real confirm applies the viewed week and closes.');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
}
