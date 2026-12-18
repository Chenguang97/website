import { h, Fragment } from '../../ui/react.js';
import { formatLocationShortLabel as label } from '../../ui/display.js';
const time = (field, value, text, extra = {}) => h('label', null, text, h('input', { type: 'time', step: '60', 'data-field': field, defaultValue: value, ...extra }));
export function LunchFields({ lunch }) {
  if (lunch.mode === 'none') return null;
  const input = (field, name) => h('input', { type: 'time', step: '60', 'data-lunch': field, defaultValue: lunch[field], 'aria-label': name });
  return lunch.mode === 'fixed' ? h(Fragment, null, h('label', null, '开始时间', input('start')), h('label', null, '结束时间', input('end')))
    : h(Fragment, null, h('fieldset', { className: 'planner-lunch-range' }, h('legend', null, '可安排范围'), h('div', null, input('start', '可安排范围开始时间'), h('span', { 'aria-hidden': true }, '–'), input('end', '可安排范围结束时间'))),
      h('label', { className: 'planner-lunch-duration' }, '休息时长', h('span', null, h('input', { type: 'number', min: '1', step: '1', 'data-lunch': 'duration', defaultValue: lunch.duration, 'aria-label': '休息时长（分钟）' }), h('span', null, '分钟'))));
}
export function TravelRoutes({ rows }) {
  return rows.length ? h('table', { className: 'planner-travel-table' },
    h('thead', null, h('tr', null, ...['路线', '通勤时间（分钟）', '来源', ''].map((text, index) => h('th', { key: index, scope: 'col' }, text)))),
    h('tbody', null, rows.map(row => h('tr', { key: JSON.stringify([row.from, row.to]), 'data-travel-direction': '', 'data-from': row.from, 'data-to': row.to },
      h('th', { scope: 'row' }, `${label(row.from)} → ${label(row.to)}`),
      h('td', null, h('input', { type: 'number', min: '1', step: '1', 'data-travel-minutes': '', defaultValue: row.minutes ?? '', placeholder: '保留分时设置', 'aria-label': `${label(row.from)}到${label(row.to)}的总通勤分钟数` })),
      h('td', { className: 'planner-travel-source' }, row.adjusted ? row.minutes === null ? '已有分时调整' : '个人调整' : '系统预设'),
      h('td', null, row.adjusted ? h('button', { type: 'button', className: 'text-button', 'data-planner-action': 'reset-travel' }, '恢复预设') : null)))))
    : h('p', { className: 'coach-filter-note' }, '当前范围没有需要跨冰场通勤的路线。');
}
export function SettingsView({ config, service, travelOpen }) {
  return h(Fragment, null,
    h('section', { className: 'planner-section planner-commute-section' }, h('h4', null, '课间与通勤'),
      ...[['sameRinkGap', '课间休息', config.sameRinkGap, '课间休息（分钟）'], ['onlinePreparationMinutes', '线上课前准备时间', config.onlinePreparationMinutes ?? 0, '线上课前准备时间（分钟）']].map(([field, text, value, aria]) =>
        h('label', { key: field, className: 'planner-gap-setting' }, text, h('span', null, h('input', { 'data-config': field, type: 'number', min: '0', step: '1', defaultValue: value, 'aria-label': aria }), ' 分钟'))),
      h('p', { className: 'coach-filter-note' }, 'Zoom 无通勤；课前准备与课间休息取较长值，通勤另计。'),
      h('details', { className: 'planner-travel-details', 'data-travel-details': '', open: Boolean(travelOpen) }, h('summary', null, '查看／调整通勤时间'), h('div', { 'data-travel-routes': '' })),
      h('p', { className: 'coach-filter-note planner-travel-estimate-note' }, service ? '地图未配置，请核对并填写通勤时间；已有手动设置保留。' : '通勤为演示估算，非地图结果；已含缓冲，请核对。')),
    h('section', { className: 'planner-section' }, h('h4', null, '午休与其他休息'), h('fieldset', { className: 'planner-lunch-modes' }, h('legend', null, '午休安排'),
      h('div', { className: 'planner-lunch-options' }, [['none', '不预留午休'], ['flexible', '自动安排午休'], ['fixed', '固定午休时间']].map(([mode, text]) => h('label', { key: mode }, h('input', { type: 'radio', name: 'plannerLunchMode', 'data-lunch': 'mode', value: mode, defaultChecked: config.lunch.mode === mode }), h('span', null, text))))),
      h('p', { className: 'coach-filter-note', 'data-lunch-note': '', hidden: config.lunch.mode !== 'flexible' }, '午休需连续，通勤不计入午休。'),
      h('div', { className: 'planner-lunch-fields', 'data-lunch-fields': '', hidden: config.lunch.mode === 'none' }),
      h('div', null, config.rests.map((rest, index) => h('div', { key: index, className: 'planner-window', 'data-rest': index },
        h('span', { className: 'planner-days' }, [...'一二三四五六日'].map((day, weekday) => h('label', { key: day }, h('input', { type: 'checkbox', 'data-field': 'days', value: weekday, defaultChecked: rest.days.includes(weekday) }), `周${day}`))),
        time('start', rest.start, '休息开始'), time('end', rest.end, '结束'), h('button', { type: 'button', className: 'text-button', 'data-planner-action': 'remove-rest' }, '移除')))),
      h('button', { type: 'button', className: 'text-button planner-add-rest', 'data-planner-action': 'add-rest' }, '＋添加其他休息')));
}
