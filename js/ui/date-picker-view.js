import { h, renderInto, unmountFrom } from './react.js';
import { createDatePickerMenu } from './date-picker-menu.js';
// DOM presentation only; no business values or document-level event ownership.
export function createDatePickerView({ popover, template, idPrefix, onMonthChange, onYearChange, confirmSelection = false }) {
  const document = popover.ownerDocument, previous = [...popover.childNodes];
  popover.replaceChildren(template.content.cloneNode(true));
  function menuTrigger(selector, label) {
    const source = popover.querySelector(selector), button = document.createElement('button');
    button.type = 'button'; button.setAttribute(selector.slice(1, -1), '');
    button.setAttribute('aria-label', source.getAttribute('aria-label') || label);
    source.replaceWith(button); return button;
  }
  const month = menuTrigger('[data-date-month]', '月份'), year = menuTrigger('[data-date-year]', '年份'), grid = popover.querySelector('[data-date-grid]');
  month.id = `${idPrefix}Month`; year.id = `${idPrefix}Year`; grid.id = `${idPrefix}DateGrid`;
  const monthMenu = createDatePickerMenu({ trigger: month, onSelect: onMonthChange });
  const yearMenu = createDatePickerMenu({ trigger: year, onSelect: onYearChange });
  if (confirmSelection) {
    const actions = document.createElement('div');
    actions.className = 'coach-date-confirm-actions';
    renderInto(actions, ['cancel', 'confirm'].map((action, index) => h('button', { key: action, type: 'button', className: 'ghost-button', 'data-date-action': action }, ['取消', '确认'][index])));
    popover.append(actions);
  }
  return {
    month, year, grid,
    focus(date) { grid.querySelector(`[data-date="${date}"]`)?.focus(); },
    render(state) {
      monthMenu.render(state.months.map(item => ({ ...item, label: `${item.value + 1}月` })), state.month);
      yearMenu.render(state.years.map(item => ({ ...item, label: `${item.value}年` })), state.year);
      renderInto(grid, h(DateCells, { days: state.days }));
      popover.querySelector('[data-date-action="previous-month"]').disabled = !state.previousAllowed;
      popover.querySelector('[data-date-action="next-month"]').disabled = !state.nextAllowed;
      const confirm = popover.querySelector('[data-date-action="confirm"]');
      if (confirm) confirm.disabled = !state.canConfirm;
    },
    closeMenus() { monthMenu.close(); yearMenu.close(); },
    destroy() { const actions = popover.querySelector('.coach-date-confirm-actions'); if (actions) unmountFrom(actions); unmountFrom(grid); monthMenu.destroy(); yearMenu.destroy(); popover.replaceChildren(...previous); },
  };
}

function DateCells({ days }) {
  return days.map(day => h('button', {
    key: day.date, type: 'button', 'data-date': day.date, role: 'gridcell',
    'aria-label': new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date(`${day.date}T00:00:00`)),
    'aria-selected': String(day.selected), disabled: day.disabled, tabIndex: day.active ? 0 : -1,
    'aria-current': day.today ? 'date' : undefined,
    className: [day.outside && 'is-outside', day.today && 'is-today', day.selected && 'is-selected'].filter(Boolean).join(' '),
  }, String(day.day)));
}
