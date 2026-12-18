import { h, Fragment, renderInto } from './react.js';
import { minuteOf, timeOf } from '../domain/calendar-primitives.mjs';
import { fullDayEnd } from '../core/config.js';

// End-time <select> whose last option is the day end (24:00). It replaces the
// former separate "当日 24:00" toggle: one control, one value, no input-type swap.
const step = 15;
const dayEndMinute = minuteOf(fullDayEnd);
const optionLabel = (minute, startMinute) => {
  const time = minute === dayEndMinute ? `${fullDayEnd}（当日结束）` : timeOf(minute);
  if (!Number.isFinite(startMinute) || minute <= startMinute) return time;
  const span = minute - startMinute, hours = Math.floor(span / 60), rest = span % 60;
  return `${time} · ${[hours && `${hours} 小时`, rest && `${rest} 分钟`].filter(Boolean).join(' ')}`;
};

export function endTimeOptions(start, value = '') {
  const startMinute = minuteOf(start), current = minuteOf(value);
  const first = Number.isFinite(startMinute) ? Math.min(dayEndMinute, Math.floor(startMinute / step) * step + step) : step;
  const minutes = new Set();
  for (let minute = first; minute <= dayEndMinute; minute += step) minutes.add(minute);
  // Preserve an existing off-grid or earlier value rather than silently changing it.
  if (Number.isFinite(current)) minutes.add(current);
  return [...minutes].sort((a, b) => a - b).map(minute => ({ value: timeOf(minute), label: optionLabel(minute, startMinute) }));
}

export function renderEndTimeSelect(select, start, value = select.value) {
  renderInto(select, h(Fragment, null,
    h('option', { value: '', disabled: true }, '请选择结束时间'),
    ...endTimeOptions(start, value).map(option => h('option', { key: option.value, value: option.value }, option.label))));
  select.value = value;
  if (select.value !== value) select.value = '';
}
