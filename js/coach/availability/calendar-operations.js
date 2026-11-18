import { createControlScope } from "../../ui/control-lifecycle.js";
import { resolveWorkTimeTarget } from "./work-time-model.js";
import { ensureEditingRange } from './editing-range.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { addDaysIso } from '../../core/utils-data.js';
import { minuteOf, timeOf } from "../../domain/calendar-primitives.mjs";
import { selectOpenRange, shiftOpenSelection } from '../../domain/open-availability-operations.mjs';
import { clearCalendarFeedback, showCalendarFeedback } from './status.js';
import { changeOpenAvailability } from './actions.js';
import { getPlanningScope } from './planner-state.js';
import { getOpenClipboard, copyOpenRanges, getOpenSelection, setOpenSelection, getOpenPasteTarget, setOpenPasteTarget } from './calendar-selection.js';
import { visibleOpenRanges, renderOpenSelection, updateOpenSelectionHover, renderOpenAvailabilityBlocks, placeOpenBlock, operationScopeLabel } from './open-block-render.js';
import { renderCalendarRinkOptions } from './render.js';
import { openWorkTimeEditor } from './work-time-editor.js';

let controller = null;
let drag = null;
let suppressClick = false;
let menuReturnFocus = null;
const calendar = () => elements.dragCalendar;
function report(message, error = false) {
  if (!drag) showCalendarFeedback(message, error);
}
function dayLabel(date) { return `${date} 周${'日一二三四五六'[new Date(`${date}T12:00:00Z`).getUTCDay()]}`; }
function sourceAt(node) {
  const block = node.closest('.calendar-open-block');
  return block ? visibleOpenRanges()[Number(block.dataset.openRange)] : null;
}
function select(value, target = null) { setOpenSelection(value); if (target) setOpenPasteTarget(target); renderOpenSelection(); }
function closeMenu(focus = false) {
  elements.coachOpenContextMenu.hidden = true;
  if (focus && menuReturnFocus?.isConnected) menuReturnFocus.focus();
}
function complete(removals, additions, scope = getPlanningScope(), options = {}) {
  if (!ensureEditingRange()) { report('请先修正编辑范围，再重试。', true); return false; }
  const error = changeOpenAvailability(removals, additions, scope, options);
  if (error) report(error, true);
  if (!error) { setOpenSelection(null); renderOpenAvailabilityBlocks(); }
  return !error;
}
function copy(selection) {
  if (!selection.ranges.length) { report('选区内没有开放安排，无法复制。预约卡片仅作参考。', true); return; }
  copyOpenRanges(selection.ranges, selection.kind === 'day' ? 'day' : 'range', selection);
  renderOpenSelection();
  report('已复制开放安排，已有预约不会被复制。');
}
function daySelection(date) { return { kind: 'day', date, start: '00:00', end: '24:00', ranges: visibleOpenRanges().filter((range) => range.date === date) }; }
function paste(target) {
  const clipboard = getOpenClipboard();
  if (!clipboard) { report('请先复制开放时段或选区。', true); return; }
  if (!target) { report('请先点击目标日期和时间位置，再粘贴。', true); return; }
  if (clipboard.kind === 'day' && target.kind !== 'day') { report('已复制整天安排，请点击目标日期表头后粘贴。', true); return; }
  if (clipboard.kind !== 'day' && target.kind === 'day') { report('已复制时间选区，请点击目标时间格后粘贴。', true); return; }
  const week = elements.calendarWeekStart.value;
  if (target.date < week || target.date > addDaysIso(week, 6)) { report('请在当前周重新选择粘贴目标。', true); return; }
  const shifted = target.kind === 'day' ? { date: target.date, start: '00:00', end: '24:00', ranges: clipboard.ranges.map((range) => ({ ...range, date: target.date })) } : shiftOpenSelection(clipboard, target.date, target.minutes);
  if (!window.confirm(`粘贴到 ${dayLabel(shifted.date)} ${shifted.start}–${shifted.end}？\n将覆盖目标范围内的开放设置，保留范围外的时段。\n${operationScopeLabel()}。已有预约保持不变，确认后仍需保存更改。`)) return;
  complete([], shifted.ranges, getPlanningScope(), { replacements: [{ date: shifted.date, start: shifted.start, end: shifted.end }] });
}
function showMenu(target, x, y, focusNode) {
  closeMenu(); menuReturnFocus = focusNode;
  const menu = elements.coachOpenContextMenu; menu.replaceChildren();
  const note = document.createElement('p'); note.textContent = `${operationScopeLabel()}。粘贴仅覆盖目标范围，已有预约保持不变。`; note.className = 'coach-open-menu-note'; note.setAttribute('role', 'presentation'); menu.append(note);
  const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
  function item(label, action, disabled = false, shortcut = null) {
    const button = document.createElement('button'); button.type = 'button';
    const caption = document.createElement('span'); caption.className = 'coach-open-menu-label'; caption.textContent = label; button.append(caption);
    if (shortcut) {
      const hint = document.createElement('kbd'); hint.className = 'coach-open-menu-shortcut'; hint.textContent = mac ? `⌘${shortcut}` : `Ctrl+${shortcut}`; hint.setAttribute('aria-hidden', 'true'); button.append(hint);
      button.setAttribute('aria-keyshortcuts', `${mac ? 'Meta' : 'Control'}+${shortcut}`);
    }
    button.setAttribute('role', 'menuitem'); button.disabled = disabled;
    button.addEventListener('click', () => { closeMenu(); action(); }); menu.append(button);
  }
  const selected = target.kind === 'day' ? daySelection(target.date) : target.selection;
  if (selected) {
    if (selected.ranges.length === 1) item('编辑', () => openWorkTimeEditor(resolveWorkTimeTarget(selected.date, undefined, selected.ranges[0])));
    item(target.kind === 'day' ? '复制当天安排' : '复制', () => copy(selected), !selected.ranges.length, 'C');
    if (target.kind !== 'day') {
      const location = elements.calendarLocationType.value;
      if (location) item(location === 'Unavailable' ? '关闭选中范围' : `设为${elements.calendarLocationType.selectedOptions[0]?.textContent || location}开放`, () => complete(selected.ranges, location === 'Unavailable' ? [] : [{ date: selected.date, start: selected.start, end: selected.end, location }]));
      item('删除选中开放时段', () => complete(selected.ranges, []), !selected.ranges.length);
    }
  }
  const clipboard = getOpenClipboard(), day = target.kind === 'day';
  const available = clipboard && (day ? clipboard.kind === 'day' : clipboard.kind !== 'day');
  const label = day ? `当天安排到${dayLabel(target.date)}` : `到${dayLabel(target.date)} ${timeOf(target.minutes)}`;
  item(`粘贴${label}`, () => paste(target), !available, 'V');
  if (!available) { const hint = document.createElement('p'); hint.className = 'coach-open-menu-note'; hint.textContent = day ? '先在日期表头复制当天安排。' : clipboard?.kind === 'day' ? '整天安排请在目标日期表头粘贴。' : '先复制时间选区，再选择目标时间格。'; menu.append(hint); }
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
  menu.querySelector('button:not(:disabled)')?.focus();
}
function cellTarget(cell) { return { kind: 'cell', date: addDaysIso(elements.calendarWeekStart.value, Number(cell.dataset.dayIndex)), minutes: Number(cell.dataset.minutes), duration: Number(cell.dataset.duration || 30) }; }
function hitCell(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const hits = document.elementsFromPoint?.(x, y) || [document.elementFromPoint?.(x, y)].filter(Boolean);
  for (const node of hits) { const cell = node.closest('.calendar-cell'); if (cell && calendar().contains(cell)) return cell; }
  return [...calendar().querySelectorAll('.calendar-cell')].find((cell) => { const rect = cell.getBoundingClientRect(); return rect.width > 0 && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom; });
}
function targetAt(event) {
  const direct = event.target.closest('.calendar-cell'), hit = direct || hitCell(event.clientX, event.clientY);
  if (hit) {
    const target = cellTarget(hit), rect = hit.getBoundingClientRect();
    if (rect.height > 0 && Number.isFinite(event.clientY)) target.pointMinutes = target.minutes + Math.max(0, Math.min(target.duration - 0.001, (event.clientY - rect.top) / rect.height * target.duration));
    return target;
  }
  const range = sourceAt(event.target);
  return range ? { kind: 'cell', date: range.date, minutes: Math.floor(minuteOf(range.start) / 30) * 30, duration: 30 } : null;
}
// Setting always uses the full chosen grid envelope, including currently closed gaps.
function settingRange(target, until = target) {
  const start = Math.min(target.minutes, until.minutes), end = Math.max(target.minutes + target.duration, until.minutes + until.duration);
  return { ...selectOpenRange(visibleOpenRanges(), target.date, start, end), start: timeOf(start), end: timeOf(end) };
}
function applySetting(range, location, scope = getPlanningScope()) {
  complete([], location === 'Unavailable' ? [] : [{ date: range.date, start: range.start, end: range.end, location }], scope, { replacements: [{ date: range.date, start: range.start, end: range.end }] });
}
function selectCell(target) { return selectOpenRange(visibleOpenRanges(), target.date, target.minutes, target.minutes + target.duration); }
function selectBlock(target, source = null) {
  const ranges = visibleOpenRanges(), point = target.pointMinutes ?? target.minutes;
  const range = source || ranges.find((item) => item.date === target.date && minuteOf(item.start) <= point && minuteOf(item.end) > point)
    || ranges.find((item) => item.date === target.date && minuteOf(item.start) < target.minutes + target.duration && minuteOf(item.end) > target.minutes);
  return range ? { kind: 'range', date: range.date, start: range.start, end: range.end, ranges: [range] } : selectCell(target);
}
function selectedAt(target) {
  const selected = getOpenSelection();
  return selected?.kind === 'range' && selected.date === target.date && minuteOf(selected.start) < target.minutes + target.duration && minuteOf(selected.end) > target.minutes ? selected : null;
}
function clearDrag(restore = false) {
  if (!drag) return;
  const operation = drag; drag = null;
  delete calendar().dataset.openGesture;
  for (const [node, title] of operation.titles || []) if (node.isConnected) node.title = title;
  if (operation.hint !== undefined) elements.calendarPaintHint.textContent = operation.hint;
  calendar().querySelectorAll('.calendar-open-drop').forEach((node) => node.remove());
  if (restore && operation.mode === 'select') select(operation.previous);
  if (calendar().hasPointerCapture?.(operation.pointerId)) calendar().releasePointerCapture(operation.pointerId);
}
export function cancelOpenCalendarInteraction() { clearDrag(true); closeMenu(); }
export function initializeOpenCalendarOperations() {
  if (controller) return controller;
  const scope = createControlScope();
  let destroyed = false;
  scope.listen(elements.coachOpenActions, 'click', (event) => {
    const button = event.target.closest('[data-open-action]');
    if (!button || button.disabled) return;
    closeMenu();
    const selected = getOpenSelection();
    switch (button.dataset.openAction) {
      case 'add':
        [...elements.methodButtons].find((item) => item.dataset.method === 'dropdownPanel').click();
        elements.dropdownOpenSlots.querySelector('[data-planner-action="add-work-range"]')?.focus();
        break;
      case 'select': elements.calendarLocationType.value = ''; renderCalendarRinkOptions(); renderOpenSelection(); break;
      case 'edit': if (selected?.ranges.length === 1) openWorkTimeEditor(resolveWorkTimeTarget(selected.date, undefined, selected.ranges[0])); break;
      case 'copy': if (selected) copy(selected); break;
      case 'paste': paste(getOpenPasteTarget()); break;
      case 'delete':
        if (selected?.ranges.length && window.confirm(`删除 ${dayLabel(selected.date)} ${selected.start}–${selected.end} 的开放设置？\n${operationScopeLabel()}。已有预约保持不变，确认后仍需保存更改。`)) complete(selected.ranges, []);
        break;
    }
  });
  scope.listen(calendar(), 'pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('.planning-calendar-block, .calendar-day')) return;
    const move = event.target.closest('[data-open-move]');
    const target = targetAt(event);
    if (!target && !move) return;
    event.preventDefault(); event.stopImmediatePropagation(); closeMenu();
    calendar().tabIndex = 0; calendar().focus({ preventScroll: true });

    const previous = getOpenSelection();
    if (move) {
      if (previous?.kind !== 'range' || !previous.ranges.length) return;
      drag = { mode: 'move', selection: previous, scope: getPlanningScope(), anchor: target?.minutes ?? Math.floor(minuteOf(previous.start) / 30) * 30 };
    } else { drag = { mode: 'select', anchor: target, source: sourceAt(event.target), previous, location: elements.calendarLocationType.value, scope: getPlanningScope() }; }
    Object.assign(drag, { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, target: null });
    drag.hint = elements.calendarPaintHint.textContent;
    drag.titles = [...calendar().querySelectorAll('[title]')].map((node) => [node, node.title]);
    drag.titles.forEach(([node]) => { node.title = ''; });
    calendar().dataset.openGesture = drag.mode;
    clearCalendarFeedback();
    calendar().setPointerCapture?.(event.pointerId);
  }, true);
  scope.listen(calendar(), 'pointermove', (event) => {
    if (!drag) { updateOpenSelectionHover(event.target.closest('.calendar-day') ? NaN : event.clientX, event.clientY); return; }
    if (drag.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    drag.moved = true;
    const cell = hitCell(event.clientX, event.clientY), target = cell && cellTarget(cell);
    if (drag.mode === 'select') {
      if (target?.date === drag.anchor.date) {
        drag.target = drag.location ? settingRange(drag.anchor, target) : selectOpenRange(visibleOpenRanges(), target.date, Math.min(drag.anchor.minutes, target.minutes), Math.max(drag.anchor.minutes + drag.anchor.duration, target.minutes + target.duration));
        select(drag.target);
      }
      return;
    }
    calendar().querySelectorAll('.calendar-open-drop').forEach((node) => node.remove());
    drag.target = null;
    if (!target) { elements.calendarPaintHint.textContent = '目标在日历之外，松手取消移动。'; return; }
    const start = minuteOf(drag.selection.start) + target.minutes - drag.anchor;
    const end = start + minuteOf(drag.selection.end) - minuteOf(drag.selection.start);
    if (start < 0 || end > 1440) { elements.calendarPaintHint.textContent = '目标超出当天范围，不能跨越午夜。'; return; }
    drag.target = shiftOpenSelection(drag.selection, target.date, start);
    const label = `${dayLabel(target.date)} ${drag.target.start}–${drag.target.end}`;
    const ghost = document.createElement('div'); ghost.className = 'calendar-open-drop'; ghost.setAttribute('aria-label', label); ghost.setAttribute('role', 'img');
    if (placeOpenBlock(ghost, drag.target)) calendar().append(ghost);
    elements.calendarPaintHint.textContent = `移动目标：${label}。松手完成，Esc 取消。`;
  }, true);
  scope.listen(calendar(), 'pointerup', (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const operation = drag; clearDrag(); suppressClick = true;
    if (operation.mode === 'select') {
      if (operation.location) { applySetting(operation.target || settingRange(operation.anchor), operation.location, operation.scope); return; }
      if (!operation.moved) select(selectBlock(operation.anchor, operation.source), operation.anchor);
      else { const selected = getOpenSelection(); setOpenPasteTarget({ kind: 'cell', date: selected.date, minutes: minuteOf(selected.start) }); renderOpenSelection(); }
      updateOpenSelectionHover(event.clientX, event.clientY); return;
    }
    if (!operation.moved) return;
    if (!operation.target) return;
    if (operation.selection.date === operation.target.date && operation.selection.start === operation.target.start) return;
    setOpenPasteTarget({ kind: 'cell', date: operation.target.date, minutes: minuteOf(operation.target.start) });
    complete(operation.selection.ranges, operation.target.ranges, operation.scope, { restoreUnderlying: true });
  }, true);
  for (const name of ['pointercancel', 'lostpointercapture']) scope.listen(calendar(), name, () => { if (drag) { clearDrag(true); } });
  scope.listen(calendar(), 'click', (event) => {
    if (event.target.closest('.planning-calendar-block')) return;
    if (suppressClick) { suppressClick = false; return; }
    if (event.target.closest('[data-open-move]')) return;
    const header = event.target.closest('.calendar-day');
    if (header) { const target = { kind: 'day', date: header.dataset.date }; select(daySelection(target.date), target); calendar().tabIndex = 0; calendar().focus({ preventScroll: true }); return; }
    const target = targetAt(event); if (target) {
      if (elements.calendarLocationType.value) { applySetting(settingRange(target), elements.calendarLocationType.value); return; }
      select(selectBlock(target, sourceAt(event.target)), target); calendar().tabIndex = 0; calendar().focus({ preventScroll: true }); }
  });
  scope.listen(calendar(), 'dblclick', (event) => {
    if (elements.calendarLocationType.value || event.target.closest('[data-open-move], .planning-calendar-block')) return;
    const target = targetAt(event), selected = target && (selectedAt(target) || selectBlock(target, sourceAt(event.target)));
    if (selected?.ranges.length === 1) { clearDrag(); openWorkTimeEditor(resolveWorkTimeTarget(selected.date, undefined, selected.ranges[0])); }
  });
  scope.listen(calendar(), 'contextmenu', (event) => {
    const header = event.target.closest('.calendar-day'), target = header ? { kind: 'day', date: header.dataset.date } : targetAt(event);
    if (!target) return;
    event.preventDefault(); event.stopImmediatePropagation(); clearDrag();
    if (target.kind === 'day') select(daySelection(target.date), target);
    else { target.selection = selectedAt(target) || selectBlock(target, sourceAt(event.target)); select(target.selection, target); }
    showMenu(target, event.clientX, event.clientY, event.target);
  }, true);
  scope.listen(calendar(), 'pointerleave', () => { if (!drag) updateOpenSelectionHover(NaN, NaN); });
  scope.listen(document, 'pointerdown', (event) => { if (!elements.coachOpenContextMenu.contains(event.target)) closeMenu(); });
  scope.listen(window, 'blur', () => { clearDrag(true); closeMenu(); });
  scope.listen(document, 'keydown', (event) => {
    const node = event.target instanceof Element ? event.target : null;
    const editing = node?.closest('input, textarea, select, [role="textbox"], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') || node?.isContentEditable;
    if (editing || event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Escape') { if (drag) { clearDrag(true); suppressClick = true; event.preventDefault(); } if (elements.calendarLocationType.value) { elements.calendarLocationType.value = ''; renderCalendarRinkOptions(); renderOpenSelection(); } closeMenu(true); return; }
    if (!elements.coachOpenContextMenu.hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const items = [...elements.coachOpenContextMenu.querySelectorAll('button:not(:disabled)')]; if (!items.length) return;
      const index = items.indexOf(document.activeElement), next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus(); event.preventDefault(); return;
    }
    const inCalendar = calendar().contains(event.target), inMenu = !elements.coachOpenContextMenu.hidden && elements.coachOpenContextMenu.contains(event.target);
    if (!inCalendar && !inMenu) return;
    const selected = getOpenSelection(), target = targetAt(event), header = event.target.closest('.calendar-day');
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ['c', 'v'].includes(event.key.toLowerCase())) {
      if (drag) return;
      if (event.key.toLowerCase() === 'c') { if (!selected) return; copy(selected); }
      else paste(getOpenPasteTarget());
      event.preventDefault(); closeMenu(); return;
    }
    if (event.key === 'Enter' && !event.target.closest('button:not(.calendar-cell)') && selected?.kind === 'range' && selected.ranges.length === 1) { event.preventDefault(); openWorkTimeEditor(resolveWorkTimeTarget(selected.date, undefined, selected.ranges[0])); }
    if (event.key === 'F10' && event.shiftKey) {
      const menuTarget = header ? { kind: 'day', date: header.dataset.date } : target ? { ...target, selection: selectedAt(target) || selectBlock(target, sourceAt(event.target)) }
        : selected?.kind === 'range' ? { kind: 'cell', date: selected.date, minutes: minuteOf(selected.start), selection: selected } : selected?.kind === 'day' ? { kind: 'day', date: selected.date } : null;
      if (menuTarget) { event.preventDefault(); const rect = (calendar().querySelector('.calendar-open-selection') || event.target).getBoundingClientRect(); showMenu(menuTarget, rect.right, rect.bottom, event.target); }
    }
  });
  controller = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scope.destroy();
      cancelOpenCalendarInteraction();
      elements.coachOpenContextMenu.replaceChildren();
      controller = null;
    },
  };
  return controller;
}
