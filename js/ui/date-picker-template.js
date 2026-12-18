import { h, Fragment, renderInto, unmountFrom } from './react.js';

function MonthArrow({ action, label, path }) {
  return h('button', { type: 'button', 'data-date-action': action, 'aria-label': label },
    h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false' }, h('path', { d: path })));
}
function DatePickerTemplate() {
  return h(Fragment, null,
    h('div', { className: 'coach-date-picker-heading' },
      h(MonthArrow, { action: 'previous-month', label: '上个月', path: 'm10 4-4 4 4 4' }),
      h('div', { className: 'coach-date-picker-selects' },
        h('button', { type: 'button', 'data-date-month': '', 'aria-label': '月份' }),
        h('button', { type: 'button', 'data-date-year': '', 'aria-label': '年份' })),
      h(MonthArrow, { action: 'next-month', label: '下个月', path: 'm6 4 4 4-4 4' })),
    h('div', { className: 'coach-date-picker-weekdays', 'aria-hidden': 'true' }, ...[...'一二三四五六日'].map(day => h('span', { key: day }, day))),
    h('div', { 'data-date-grid': '', className: 'coach-date-picker-grid', role: 'grid', 'aria-label': '日期' }));
}
// Preserve the template factory contract for explicit/custom-template callers.
export function createDatePickerTemplate(document) {
  const template = document.createElement('template');
  const staging = document.createElement('div');
  renderInto(staging, h(DatePickerTemplate));
  template.content.append(...[...staging.childNodes].map(node => node.cloneNode(true)));
  unmountFrom(staging);
  return template;
}
