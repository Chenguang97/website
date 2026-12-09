// One role-neutral presentation factory; callers own the trigger and panel.
// Static markup only: external text and dates are rendered by date-picker-view.
export function createDatePickerTemplate(document) {
  const template = document.createElement('template');
  template.innerHTML = `
<div class="coach-date-picker-heading">
  <button type="button" data-date-action="previous-month" aria-label="上个月"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m10 4-4 4 4 4"/></svg></button>
  <div class="coach-date-picker-selects">
    <button type="button" data-date-month aria-label="月份"></button>
    <button type="button" data-date-year aria-label="年份"></button>
  </div>
  <button type="button" data-date-action="next-month" aria-label="下个月"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 4 4 4-4 4"/></svg></button>
</div>
<div class="coach-date-picker-weekdays" aria-hidden="true"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
<div data-date-grid class="coach-date-picker-grid" role="grid" aria-label="日期"></div>
  `;
  return template;
}
