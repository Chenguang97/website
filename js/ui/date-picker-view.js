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
    for (const [action, label] of [['cancel', '取消'], ['confirm', '确认']]) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ghost-button';
      button.dataset.dateAction = action; button.textContent = label;
      actions.append(button);
    }
    popover.append(actions);
  }
  return {
    month, year, grid,
    focus(date) { grid.querySelector(`[data-date="${date}"]`)?.focus(); },
    render(state) {
      monthMenu.render(state.months.map(item => ({ ...item, label: `${item.value + 1}月` })), state.month);
      yearMenu.render(state.years.map(item => ({ ...item, label: `${item.value}年` })), state.year);
      grid.replaceChildren(...state.days.map(day => {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.date = day.date;
        button.setAttribute('role', 'gridcell');
        button.setAttribute('aria-label', new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date(`${day.date}T00:00:00`)));
        button.setAttribute('aria-selected', String(day.selected)); button.disabled = day.disabled; button.tabIndex = day.active ? 0 : -1;
        if (day.today) button.setAttribute('aria-current', 'date');
        button.textContent = String(day.day);
        button.classList.toggle('is-outside', day.outside); button.classList.toggle('is-today', day.today); button.classList.toggle('is-selected', day.selected);
        return button;
      }));
      popover.querySelector('[data-date-action="previous-month"]').disabled = !state.previousAllowed;
      popover.querySelector('[data-date-action="next-month"]').disabled = !state.nextAllowed;
      const confirm = popover.querySelector('[data-date-action="confirm"]');
      if (confirm) confirm.disabled = !state.canConfirm;
    },
    closeMenus() { monthMenu.close(); yearMenu.close(); },
    destroy() { monthMenu.destroy(); yearMenu.destroy(); popover.replaceChildren(...previous); },
  };
}
