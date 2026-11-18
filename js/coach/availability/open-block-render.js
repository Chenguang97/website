import { calendarContours, calendarChangedRegions } from '../../ui/calendar-contours.mjs';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { coreDayStart, coreDayEnd, fullDayStart, fullDayEnd, currentCoachId } from '../../core/config.js';
import { getCoachUnderlyingAvailability } from '../../core/scheduling-rules.js';
import { addDaysIso } from '../../core/utils-data.js';
import { minuteOf } from "../../domain/calendar-primitives.mjs";
import { formatLocationShortLabel } from '../../ui/display.js';
import { getRinkColor } from '../calendar-colors.js';
import { availabilityShowsFullDay } from './view-state.js';
import { selectOpenRange } from '../../domain/open-availability-operations.mjs';
import { getOpenSelection, setOpenSelection, getOpenClipboard, getOpenPasteTarget, setOpenPasteTarget } from './calendar-selection.js';
import { getPlanningScope } from './planner-state.js';
export function visibleOpenRanges() {
  const week = elements.calendarWeekStart.value;
  return getCoachUnderlyingAvailability(currentCoachId, week, addDaysIso(week, 6));
}
export function operationScopeLabel() {
  const scope = getPlanningScope();
  return scope.mode === 'weekly' ? `每周重复 · ${scope.start} 至 ${scope.end}；保留单日特殊安排` : '指定日期 · 仅修改所选日期';
}
export function placeOpenBlock(node, range) {
  const start = minuteOf(availabilityShowsFullDay() ? fullDayStart : coreDayStart);
  const end = minuteOf(availabilityShowsFullDay() ? fullDayEnd : coreDayEnd);
  const day = Math.round((new Date(`${range.date}T12:00:00Z`) - new Date(`${elements.calendarWeekStart.value}T12:00:00Z`)) / 86400000);
  const from = Math.max(start, minuteOf(range.start)), until = Math.min(end, minuteOf(range.end));
  if (day < 0 || day > 6 || until <= from) return false;
  node.style.gridColumn = String(day + 2);
  node.style.gridRow = `${2 + from - start} / span ${until - from}`;
  node.style.setProperty('--rink-color', getRinkColor(range.location));
  return true;
}
export function renderOpenAvailabilityBlocks() {
  const calendar = elements.dragCalendar;
  calendar.classList.add('has-open-blocks');
  calendar.querySelectorAll('.calendar-open-block').forEach((node) => node.remove());
  const ranges = visibleOpenRanges();
  let selected = getOpenSelection();
  if (selected?.kind === 'range') {
    selected = { ...selected, ranges: selectOpenRange(ranges, selected.date, minuteOf(selected.start), minuteOf(selected.end)).ranges };
    setOpenSelection(selected);
  }
  for (const [index, range] of ranges.entries()) {
    const node = document.createElement('div');
    node.className = 'calendar-open-block';
    if (!placeOpenBlock(node, range)) continue;
    node.dataset.openRange = String(index);
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    const active = selected?.kind === 'day' && selected.date === range.date;
    node.classList.toggle('is-open-selected', Boolean(active));
    node.setAttribute('aria-pressed', String(Boolean(active)));
    const label = `${range.date} ${range.start}–${range.end} · ${formatLocationShortLabel(range.location)}`;
    node.setAttribute('aria-label', `${label}；单击选中后可用日历操作栏编辑`);
    node.title = label;
    calendar.append(node);
  }
  calendar.querySelectorAll('.calendar-day').forEach((header) => {
    header.tabIndex = 0; header.setAttribute('role', 'button');
    const active = selected?.kind === 'day' && selected.date === header.dataset.date;
    header.classList.toggle('is-open-day-selected', Boolean(active));
    header.setAttribute('aria-pressed', String(Boolean(active)));
    header.setAttribute('aria-label', `${header.dataset.date}；单击选中当天全部开放时段，可用日历操作栏复制或粘贴`);

  });
  renderOpenSelection();
}

export function renderOpenSelection() {
  const week = elements.calendarWeekStart.value;
  const inWeek = (date) => date >= week && date <= addDaysIso(week, 6);
  if (getOpenSelection() && !inWeek(getOpenSelection().date)) setOpenSelection(null);
  if (getOpenPasteTarget() && !inWeek(getOpenPasteTarget().date)) setOpenPasteTarget(null);
  let selected = getOpenSelection();
  const ranges = visibleOpenRanges();
  if (selected?.kind === 'day') {
    selected = { ...selected, ranges: ranges.filter((range) => range.date === selected.date) };
    setOpenSelection(selected);
  }
  renderOpenActions(selected);
  elements.dragCalendar.querySelectorAll('.calendar-open-block').forEach((node) => {
    const range = ranges[Number(node.dataset.openRange)];
    const active = selected?.kind === 'day' && selected.date === range?.date;
    node.classList.toggle('is-open-selected', Boolean(active)); node.setAttribute('aria-pressed', String(Boolean(active)));
  });
  elements.dragCalendar.querySelectorAll('.calendar-day').forEach((header) => {
    const active = selected?.kind === 'day' && selected.date === header.dataset.date;
    header.classList.toggle('is-open-day-selected', Boolean(active)); header.setAttribute('aria-pressed', String(Boolean(active)));
  });
  renderRangeSelection(selected);
}

function renderOpenActions(selected) {
  const clipboard = getOpenClipboard(), target = getOpenPasteTarget();
  const painting = Boolean(elements.calendarLocationType.value);
  const available = {
    edit: !painting && selected?.kind === 'range' && selected.ranges.length === 1,
    copy: !painting && selected?.ranges.length > 0,
    paste: !painting && clipboard && target && (clipboard.kind === 'day') === (target.kind === 'day'),
    delete: !painting && selected?.ranges.length > 0,
  };
  for (const button of elements.coachOpenActions.querySelectorAll('[data-open-action]')) {
    const action = button.dataset.openAction;
    if (action in available) button.disabled = !available[action];
    if (action === 'select') button.setAttribute('aria-pressed', String(!painting));
  }
  const label = selected ? `${selected.date} ${selected.kind === 'day' ? '全天' : `${selected.start}–${selected.end}`}` : '单击时段或日期表头选择操作目标';
  const copied = clipboard ? `已复制${clipboard.kind === 'day' ? '全天安排' : `${clipboard.start}–${clipboard.end}`}；请选择${clipboard.kind === 'day' ? '目标日期表头' : '目标时间格'}后粘贴。` : '';
  elements.coachOpenSelectionStatus.textContent = `${label}。${selected ? `${operationScopeLabel()}。` : ''}${copied}`;
}

function selectionRegions(selected, ranges) {
  if (selected?.kind === 'range') return [selected];
  return selected?.kind === 'day' ? ranges.filter((range) => range.date === selected.date) : [];
}
function drawContours(regions, className, exclusions = []) {
  const calendar = elements.dragCalendar;
  const start = minuteOf(availabilityShowsFullDay() ? fullDayStart : coreDayStart), end = minuteOf(availabilityShowsFullDay() ? fullDayEnd : coreDayEnd);
  const week = elements.calendarWeekStart.value;
  const rectanglesFor = (items) => items.map((range) => {
    const day = Math.round((new Date(`${range.date}T12:00:00Z`) - new Date(`${week}T12:00:00Z`)) / 86400000);
    return { x1: day, x2: day + 1, y1: Math.max(start, minuteOf(range.start)) - start, y2: Math.min(end, minuteOf(range.end)) - start };
  }).filter((rect) => rect.x1 >= 0 && rect.x2 <= 7);
  const components = calendarContours(rectanglesFor(regions), rectanglesFor(exclusions));
  if (!components.length) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `calendar-contours ${className}`); svg.setAttribute('viewBox', `0 0 7 ${end - start}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  svg.style.gridColumn = '2 / 9'; svg.style.gridRow = `2 / span ${end - start}`;
  for (const loops of components) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', loops.map((points) => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ') + ' Z').join(' '));
    path.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(path);
  }
  calendar.append(svg);
}
function renderRangeSelection(selected) {
  const calendar = elements.dragCalendar, ranges = visibleOpenRanges(), regions = selectionRegions(selected, ranges);
  const bounds = regions.length ? { date: regions[0].date, start: regions.map((range) => range.start).sort()[0], end: regions.map((range) => range.end).sort().at(-1) } : null;
  calendar.querySelectorAll('.calendar-contours').forEach((node) => node.remove());
  calendar.querySelectorAll('.calendar-open-selection').forEach((node) => node.remove());
  calendar.classList.toggle('has-open-selection', Boolean(bounds));
  calendar.querySelectorAll('.calendar-cell, .calendar-open-block').forEach((node) => {
    const range = node.classList.contains('calendar-cell') ? { date: addDaysIso(elements.calendarWeekStart.value, Number(node.dataset.dayIndex)), start: Number(node.dataset.minutes), end: Number(node.dataset.minutes) + Number(node.dataset.duration || 30) } : ranges[Number(node.dataset.openRange)];
    const from = typeof range?.start === 'number' ? range.start : minuteOf(range?.start), until = typeof range?.end === 'number' ? range.end : minuteOf(range?.end);
    node.classList.toggle('is-open-range-covered', regions.some((region) => range?.date === region.date && from < minuteOf(region.end) && until > minuteOf(region.start)));
  });
  const week = elements.calendarWeekStart.value;
  const saved = getCoachUnderlyingAvailability(currentCoachId, week, addDaysIso(week, 6), "published");
  const edits = calendarChangedRegions(saved, ranges);
  drawContours(edits, 'calendar-edit-contours', regions);
  drawContours(regions, 'calendar-selection-contours');
  if (!bounds) return;
  const node = document.createElement('div'); node.className = 'calendar-open-selection';
  if (!placeOpenBlock(node, bounds)) return;
  node.setAttribute('aria-label', `选区 ${bounds.date} ${bounds.start}–${bounds.end}`);
  if (!elements.calendarLocationType.value && selected.kind === 'range' && selected.ranges.length) {
    const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'calendar-open-move'; handle.dataset.openMove = '';
    handle.setAttribute('aria-label', `移动选区 ${selected.start}–${selected.end}`);
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('viewBox', '0 0 8 12'); icon.setAttribute('aria-hidden', 'true');
    for (const x of [2, 6]) for (const y of [2, 6, 10]) { const dot = document.createElementNS(icon.namespaceURI, 'circle'); dot.setAttribute('cx', x); dot.setAttribute('cy', y); dot.setAttribute('r', '1'); icon.append(dot); }
    handle.append(icon); node.append(handle);
  }
  calendar.append(node);
}
export function updateOpenSelectionHover(x, y) {
  const node = elements.dragCalendar.querySelector('.calendar-open-selection');
  if (!node) return;
  const rect = node.getBoundingClientRect();
  const inside = Number.isFinite(x) && Number.isFinite(y) && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  if (inside && !node.classList.contains('is-hovered')) node.style.setProperty('--open-handle-top', `${Math.max(10, Math.min(rect.height - 10, y - rect.top))}px`);
  node.classList.toggle('is-hovered', inside);
}
