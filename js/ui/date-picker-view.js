// DOM presentation only; no business values or document-level event ownership.
export function createDatePickerView({ popover, template, idPrefix }) {
  const document = popover.ownerDocument, previous = [...popover.childNodes];
  popover.replaceChildren(template.content.cloneNode(true));
  const month = popover.querySelector('[data-date-month]'), year = popover.querySelector('[data-date-year]'), grid = popover.querySelector('[data-date-grid]');
  month.id = `${idPrefix}Month`; year.id = `${idPrefix}Year`; grid.id = `${idPrefix}DateGrid`;
  function option(value, text, selected, disabled) {
    const node = document.createElement('option'); node.value = String(value); node.textContent = text; node.selected = selected; node.disabled = disabled; return node;
  }
  return {
    month, year, grid,
    focus(date) { grid.querySelector(`[data-date="${date}"]`)?.focus(); },
    render(state) {
      month.replaceChildren(...state.months.map(item => option(item.value, `${item.value + 1}月`, item.value === state.month, item.disabled)));
      year.replaceChildren(...state.years.map(item => option(item.value, `${item.value}年`, item.value === state.year, item.disabled)));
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
    },
    destroy() { popover.replaceChildren(...previous); },
  };
}
