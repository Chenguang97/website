import { h, Fragment, renderInto } from '../../ui/react.js';
import { readPlanningPreview } from '../../core/state.js';
import { coachElements } from '../../dom/coach-elements.js';
import { optimizationPreviewBasis } from './planner-state.js';
import { formatLocationShortLabel as locationLabel } from '../../ui/display.js';

function PreviewRange({ day, range, index, kind }) {
  return h('div', { className: 'planner-preview-range', 'data-preview-date': day.date, 'data-preview-kind': kind, 'data-preview-index': index },
    h('label', null, '开始', h('input', { type: 'time', step: '60', 'data-preview-field': 'start', defaultValue: range.start })),
    h('label', null, '结束', h('input', { type: 'time', step: '60', 'data-preview-field': 'end', defaultValue: range.end })),
    kind === 'open' ? h('label', null, '授课地点', h('select', { 'data-preview-field': 'location', defaultValue: range.location },
      (day.input.config.locations || []).filter(place => place.windows.length).map(place => h('option', { key: place.name, value: place.name }, locationLabel(place.name)))))
      : h('span', null, range.title || (range.source === 'lunch' ? '午休' : '休息')));
}
function PreviewDay({ day, stale }) {
  const summary = day.excluded ? '本次不更改' : day.feasible === false
    ? (day.issues?.length ? day.issues.map(issue => issue.message) : day.reasons).join(' ')
    : day.open.map(range => `${range.start}–${range.end} · ${locationLabel(range.location)}`).join('；') || '无新增开放时段';
  return h('section', { className: 'planner-preview-day', 'data-preview-date': day.date },
    h('div', { className: 'planner-timetable-day' }, h('strong', null, day.date), h('span', null, summary)),
    day.alternatives?.length ? h('div', { className: 'planner-preview-choices' }, day.alternatives.map(option =>
      h('button', { key: option.id, type: 'button', className: 'ghost-button', 'data-lunch-choice': option.id, disabled: stale }, option.label, day.choice === option.id ? ' ✓' : ''))) : null,
    day.feasible === false ? h('button', { type: 'button', className: 'text-button', 'data-skip-preview-day': '', disabled: stale }, '本次保留当天安排')
      : h(Fragment, null,
        h('p', { className: 'coach-filter-note' }, day.blocks.map(block => `${block.start}–${block.end} · ${block.kind === 'commute' ? `通勤 ${locationLabel(block.from || block.origin)} → ${locationLabel(block.to || block.destination)}` : block.title || '休息'}`).join('；')),
        h('details', null, h('summary', null, '手动调整当天方案'), h('fieldset', { className: 'planner-preview-fields', disabled: stale },
          day.open.map((range, index) => h(PreviewRange, { key: `open-${index}`, day, range, index, kind: 'open' })),
          day.blocks.map((range, index) => range.kind === 'rest' && !range.locked ? h(PreviewRange, { key: `rest-${index}`, day, range, index, kind: 'rest' }) : null)))),
    day.validationErrors?.length ? h('p', { className: 'form-message' }, day.validationErrors.join(' ')) : null);
}
function SchedulePreview({ preview, stale }) {
  const unresolved = preview.days.some(day => day.feasible === false && !day.excluded);
  const invalid = preview.days.some(day => day.validationErrors?.length);
  return h(Fragment, null,
    h('h4', null, `优化方案预览 · ${preview.scope.start}—${preview.scope.end}`),
    h('p', { className: 'coach-filter-note' }, stale ? '日历、范围或设置已变化，请重新生成方案。' : '仅调整所选日期的未预约安排，每周基础安排和已有预约不变；应用后仍需保存。'),
    preview.days.some(day => day.issues?.length) ? h('section', { className: 'planner-preview-issues' }, h('h4', null, '需要处理的日期'),
      preview.days.filter(day => day.issues?.length).map(day => h('p', { key: day.date }, h('strong', null, day.date), '：', day.issues.map(issue => issue.message).join(' '),
        day.excluded ? ' 本次保留当天安排，问题仍未解决。' : day.choiceLabel ? ` 已选择：${day.choiceLabel}` : ''))) : null,
    preview.days.map(day => h(PreviewDay, { key: day.date, day, stale })),
    h('button', { type: 'button', className: 'primary-button', 'data-apply-schedule': '', disabled: stale || invalid || unresolved || !preview.days.some(day => day.feasible !== false && !day.excluded) }, '应用方案'));
}
export function renderSchedulePreview() {
  const root = coachElements.coachSchedulePreview, preview = readPlanningPreview();
  root.hidden = !preview;
  // Preview revisions intentionally reset its native editing values as before;
  // background timetable renders with the same basis retain the keyed editor.
  renderInto(root, preview ? h(SchedulePreview, { key: JSON.stringify(preview), preview, stale: preview.basis !== optimizationPreviewBasis() }) : null);
}
