import { calendarContours, calendarChangedRegions } from '../../ui/calendar-contours.mjs';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { coreDayStart, coreDayEnd, fullDayStart, fullDayEnd, currentCoachId } from '../../core/config.js';
import { getCoachUnderlyingAvailability } from '../../core/scheduling-rules.js';
import { addDaysIso } from '../../core/utils-data.js';
import { minuteOf, timeOf } from "../../domain/calendar-primitives.mjs";
import { formatLocationShortLabel } from '../../ui/display.js';
import { getRinkColor } from '../calendar-colors.js';
import { availabilityShowsFullDay } from './view-state.js';
import { selectOpenRange } from '../../domain/open-availability-operations.mjs';
import { getOpenSelection, setOpenSelection, getOpenClipboard, getOpenPasteTarget, setOpenPasteTarget, openSelectionRanges } from './calendar-selection.js';
export function visibleOpenRanges() {
  const week = elements.calendarWeekStart.value;
  return getCoachUnderlyingAvailability(currentCoachId, week, addDaysIso(week, 6));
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
    selected = { ...selected, ranges: openSelectionRanges(selected).flatMap((range) => selectOpenRange(ranges, range.date, minuteOf(range.start), minuteOf(range.end)).ranges) };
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
    node.setAttribute('aria-label', `${label}；右键或 Shift+F10 查看编辑、复制与删除操作`);
    node.title = label;
    calendar.append(node);
  }
  calendar.querySelectorAll('.calendar-day').forEach((header) => {
    header.tabIndex = 0; header.setAttribute('role', 'button');
    const active = selected?.kind === 'day' && selected.date === header.dataset.date;
    header.classList.toggle('is-open-day-selected', Boolean(active));
    header.setAttribute('aria-pressed', String(Boolean(active)));
    header.setAttribute('aria-label', `${header.dataset.date}；单击选中当天全部开放时段，右键或 Shift+F10 复制、粘贴或删除`);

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
  elements.dragCalendar.querySelectorAll('.calendar-paste-target').forEach((node) => node.remove());
  const target = getOpenPasteTarget();
  if (target && !elements.calendarLocationType.value) {
    const marker = document.createElement('div');
    marker.className = 'calendar-paste-target';
    const label = `粘贴目标 ${target.date} ${timeOf(target.minutes)}`;
    marker.setAttribute('role', 'img');
    marker.setAttribute('aria-label', label);
    if (placeOpenBlock(marker, { date: target.date, start: timeOf(target.minutes), end: timeOf(Math.min(1440, target.minutes + target.duration)) })) elements.dragCalendar.append(marker);
  }
}

function renderOpenActions(selected) {
  const clipboard = getOpenClipboard(), target = getOpenPasteTarget();
  const ranges = openSelectionRanges(selected);
  const label = ranges.length > 1
    ? `已选 ${ranges.length} 个范围`
    : ranges.map((range) => `${range.date} ${range.start}–${range.end}`).join('');
  const copied = clipboard ? `已复制 ${clipboard.ranges.length} 段` : '';
  const destination = target ? `目标 ${target.date} ${timeOf(target.minutes)}` : '';
  elements.coachOpenSelectionStatus.textContent = [label, copied, destination].filter(Boolean).join(' · ');
  elements.coachOpenSelectionStatus.hidden = !selected && !clipboard && !target;
}

function selectionRegions(selected, ranges) {
  if (selected?.kind === 'range') return openSelectionRanges(selected);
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

  calendar.append(node);
}
