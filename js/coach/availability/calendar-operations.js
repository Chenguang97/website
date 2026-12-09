import { createControlScope } from '../../ui/control-lifecycle.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { currentCoachId } from '../../core/config.js';
import { readAvailabilityHistory } from '../../core/state.js';
import { copyCoachAvailabilitySelection } from '../../core/availability-operations.js';
import { addDaysIso } from '../../core/utils-data.js';
import { minuteOf, timeOf } from '../../domain/calendar-primitives.mjs';
import { selectOpenRange } from '../../domain/open-availability-operations.mjs';
import { resolveWorkTimeTarget } from './work-time-model.js';
import { openWorkTimeEditor } from './work-time-editor.js';
import { ensureEditingRange } from './editing-range.js';
import { getPlanningScope } from './planner-state.js';
import { changeCalendarAvailability } from './actions.js';
import { undoAvailabilityChange, redoAvailabilityChange } from './undo.js';
import { clearCalendarFeedback, showCalendarFeedback } from './status.js';
import { renderCalendarRinkOptions } from './render.js';
import { visibleOpenRanges, renderOpenSelection } from './open-block-render.js';
import { getOpenClipboard, setOpenClipboard, getOpenSelection, setOpenSelection, getOpenPasteTarget, setOpenPasteTarget, openSelectionRanges } from './calendar-selection.js';
import { openCalendarDeleteDialog, bindCalendarDeleteDialog, closeCalendarDeleteDialog } from './calendar-delete-dialog.js';

let controller = null;
let drag = null;
let suppressClick = false;
let menuReturnFocus = null;
let menuScope = null;
const calendar = () => elements.dragCalendar;
const menu = () => elements.coachOpenContextMenu;
function editing(node) {
  return node?.closest('input, textarea, select, [role="textbox"], [contenteditable]') || node?.isContentEditable;
}
function active() {
  return document.documentElement.dataset.activeCoachPanel === 'availabilityPanel'
    && !elements.calendarPanel.classList.contains('is-hidden');
}
function select(value, target = null) {
  setOpenSelection(value);
  if (target) setOpenPasteTarget(target);
  renderOpenSelection();
}
function closeMenu(focus = false) {
  menuScope?.destroy();
  menuScope = null;
  menu().hidden = true;
  if (focus && menuReturnFocus?.isConnected) menuReturnFocus.focus({ preventScroll: true });
}
function sourceAt(node) {
  const block = node.closest('.calendar-open-block');
  return block ? visibleOpenRanges()[Number(block.dataset.openRange)] : null;
}
function cellTarget(cell) {
  return { kind: 'cell', date: addDaysIso(elements.calendarWeekStart.value, Number(cell.dataset.dayIndex)), minutes: Number(cell.dataset.minutes), duration: Number(cell.dataset.duration || 30) };
}
function hitCell(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const nodes = document.elementsFromPoint?.(x, y) || [document.elementFromPoint?.(x, y)].filter(Boolean);
  for (const node of nodes) {
    const cell = node.closest('.calendar-cell');
    if (cell && calendar().contains(cell)) return cell;
  }
  return [...calendar().querySelectorAll('.calendar-cell')].find(cell => {
    const rect = cell.getBoundingClientRect();
    return rect.width > 0 && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
  });
}
function targetAt(event) {
  const direct = event.target.closest('.calendar-cell');
  const cell = direct || hitCell(event.clientX, event.clientY);
  if (cell) return cellTarget(cell);
  const range = sourceAt(event.target);
  return range ? { kind: 'cell', date: range.date, minutes: Math.floor(minuteOf(range.start) / 30) * 30, duration: 30 } : null;
}
function rectangle(anchor, until = anchor) {
  const start = timeOf(Math.min(anchor.minutes, until.minutes));
  const end = timeOf(Math.max(anchor.minutes + anchor.duration, until.minutes + until.duration));
  const first = anchor.date < until.date ? anchor.date : until.date;
  const last = anchor.date > until.date ? anchor.date : until.date;
  const selections = [];
  for (let date = first; date <= last; date = addDaysIso(date, 1)) selections.push({ date, start, end });
  return {
    kind: 'range', date: first, start, end, selections,
    ranges: selections.flatMap(range => selectOpenRange(visibleOpenRanges(), range.date, minuteOf(start), minuteOf(end)).ranges),
  };
}
function selectBlock(target, source = null) {
  const range = source || visibleOpenRanges().find(row => row.date === target.date && minuteOf(row.start) <= target.minutes && minuteOf(row.end) > target.minutes);
  return range ? { kind: 'range', date: range.date, start: range.start, end: range.end, ranges: [range] } : rectangle(target);
}
function selectedAt(target) {
  const selected = getOpenSelection();
  return openSelectionRanges(selected).some(range => range.date === target.date && minuteOf(range.start) < target.minutes + target.duration && minuteOf(range.end) > target.minutes) ? selected : null;
}
function daySelection(date) {
  return { kind: 'day', date, start: '00:00', end: '24:00', ranges: visibleOpenRanges().filter(range => range.date === date) };
}
function pasteCommand() {
  const clipboard = getOpenClipboard(), target = getOpenPasteTarget();
  return clipboard && target ? { kind: 'paste', clipboard, target: { date: target.date, start: timeOf(target.minutes) }, scope: getPlanningScope() } : null;
}
function run(command) {
  if (command.kind === 'draw') {
    setOpenSelection(null);
    renderOpenSelection();
  }
  if (command.kind !== 'delete') {
    if (!ensureEditingRange()) return { ok: false };
    const currentScope = getPlanningScope();
    if (command.scope && JSON.stringify(command.scope) !== JSON.stringify(currentScope)) {
      const result = { ok: false, reason: 'scope', message: '编辑范围已变化，请重新绘制。' };
      showCalendarFeedback(result.message, true);
      return result;
    }
    command = { ...command, scope: command.scope || currentScope };
  }
  const result = changeCalendarAvailability(command);
  if (!result.ok) showCalendarFeedback(result.message, true);
  else showCalendarFeedback(result.changed ? command.kind === 'paste' ? '已替换目标选区（含空白），已有预约保留；仍需保存后发布。' : '草稿已修改，仍需保存后发布。' : '没有需要修改的安排。');
  return result;
}
// Keyboard and menu actions deliberately share this one controller entry.
function perform(action) {
  const selected = getOpenSelection();
  if (action === 'copy') {
    const result = copyCoachAvailabilitySelection(currentCoachId, openSelectionRanges(selected));
    if (!result.ok) { showCalendarFeedback(result.message, true); return; }
    setOpenClipboard(result.clipboard);
    renderOpenSelection();
    showCalendarFeedback('已复制整个选区（含空白、地点和备注）；已有预约不会复制，粘贴保留目标预约。');
  } else if (action === 'paste') {
    const command = pasteCommand();
    if (!command) { showCalendarFeedback('请先复制选区，再单击目标时间格。', true); return; }
    run(command);
  } else if (action === 'delete') {
    openCalendarDeleteDialog(openSelectionRanges(selected), calendar());
  } else if (action === 'edit') {
    if (selected?.kind === 'range' && selected.ranges.length === 1) openWorkTimeEditor(resolveWorkTimeTarget(selected.ranges[0].date, undefined, selected.ranges[0]));
  } else if (action === 'undo') undoAvailabilityChange();
  else if (action === 'redo') redoAvailabilityChange();
}
function showMenu(x, y, focusNode) {
  closeMenu();
  menuReturnFocus = focusNode;
  menuScope = createControlScope();
  menu().replaceChildren();
  const note = document.createElement('p');
  note.className = 'coach-open-menu-note';
  note.textContent = '粘贴替换整个选区（含空白），已有预约保留；锁定、休息或不可预约占用不能覆盖。';
  menu().append(note);
  const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
  function item(label, action, reason = '', shortcut = '') {
    const button = document.createElement('button');
    button.type = 'button'; button.setAttribute('role', 'menuitem');
    button.dataset.calendarAction = action;
    const caption = document.createElement('span');
    caption.className = 'coach-open-menu-label'; caption.textContent = label; button.append(caption);
    if (shortcut) {
      const hint = document.createElement('kbd'); hint.className = 'coach-open-menu-shortcut';
      hint.textContent = shortcut === 'Delete' ? 'Delete' : `${mac ? '⌘' : 'Ctrl+'}${shortcut}`;
      hint.setAttribute('aria-hidden', 'true'); button.append(hint);
      button.setAttribute('aria-keyshortcuts', shortcut === 'Delete' ? 'Delete' : `${mac ? 'Meta' : 'Control'}+${shortcut}`);
    }
    button.disabled = Boolean(reason);
    if (reason) {
      button.title = reason;
      const why = document.createElement('small'); why.textContent = reason;
      why.id = `coachCalendarActionReason-${action}`;
      button.setAttribute('aria-describedby', why.id);
      button.append(why);
    }
    menuScope.listen(button, 'click', () => { closeMenu(true); perform(action); });
    menu().append(button);
  }
  const selected = getOpenSelection(), selections = openSelectionRanges(selected);
  const copying = copyCoachAvailabilitySelection(currentCoachId, selections);
  const command = pasteCommand();
  const pasting = command ? changeCalendarAvailability(command, { preflight: true }) : { message: '先复制选区，再单击目标时间格。' };
  const deleting = changeCalendarAvailability({ kind: 'delete', mode: 'once', ranges: selections }, { preflight: true });
  const history = readAvailabilityHistory();
  item('编辑', 'edit', selected?.kind === 'range' && selected.ranges.length === 1 ? '' : '请选择一个开放时段。');
  item(selected?.kind === 'day' ? '复制当天安排' : '复制', 'copy', copying.ok ? '' : copying.message, 'C');
  item('粘贴到选中目标', 'paste', pasting.ok ? '' : pasting.message, 'V');
  item('删除选中开放时段', 'delete', deleting.ok ? '' : deleting.message, 'Delete');
  item('撤销', 'undo', history.canUndo ? '' : '没有可撤销的开放时间修改。', 'Z');
  item('重做', 'redo', history.canRedo ? '' : '没有可重做的开放时间修改。', 'Shift+Z');
  menu().hidden = false;
  const rect = menu().getBoundingClientRect();
  menu().style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu().style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
  menu().querySelector('button:not(:disabled)')?.focus();
}
function clearDrag(restore = false) {
  if (!drag) return;
  const operation = drag; drag = null;
  delete calendar().dataset.openGesture;
  if (restore) { setOpenSelection(operation.previous); setOpenPasteTarget(operation.previousTarget); renderOpenSelection(); }
  if (calendar().hasPointerCapture?.(operation.pointerId)) calendar().releasePointerCapture(operation.pointerId);
}
export function cancelOpenCalendarInteraction() {
  clearDrag(true); closeMenu(); closeCalendarDeleteDialog();
}
export function initializeOpenCalendarOperations() {
  if (controller) return controller;
  const scope = createControlScope();
  let destroyed = false;
  bindCalendarDeleteDialog(scope);
  scope.listen(calendar(), 'pointerdown', event => {
    if (!active() || event.button !== 0 || event.target.closest('.planning-calendar-block, .calendar-day')) return;
    const target = targetAt(event); if (!target) return;
    event.preventDefault(); event.stopImmediatePropagation(); closeMenu();
    calendar().tabIndex = 0; calendar().focus({ preventScroll: true });
    suppressClick = false;
    drag = { pointerId: event.pointerId, anchor: target, target, source: sourceAt(event.target), location: elements.calendarLocationType.value, scope: getPlanningScope(),
      x: event.clientX, y: event.clientY, moved: false, previous: getOpenSelection(), previousTarget: getOpenPasteTarget() };
    calendar().dataset.openGesture = drag.location ? 'draw' : 'select';
    clearCalendarFeedback();
    calendar().setPointerCapture?.(event.pointerId);
  }, true);
  scope.listen(calendar(), 'pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    const cell = hitCell(event.clientX, event.clientY); if (!cell) return;
    drag.moved = true; drag.target = cellTarget(cell);
    select(rectangle(drag.anchor, drag.target));
  }, true);
  scope.listen(calendar(), 'pointerup', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const operation = drag; clearDrag(); suppressClick = true;
    if (operation.location) {
      const selected = rectangle(operation.anchor, operation.target);
      run({ kind: 'draw', scope: operation.scope, ranges: selected.selections.map(range => ({ ...range, location: operation.location })) });
    } else if (!operation.moved) select(selectBlock(operation.anchor, operation.source), operation.anchor);
    else select(rectangle(operation.anchor, operation.target));
  }, true);
  for (const name of ['pointercancel', 'lostpointercapture']) scope.listen(calendar(), name, () => clearDrag(true));
  scope.listen(calendar(), 'click', event => {
    if (!active() || event.target.closest('.planning-calendar-block')) return;
    if (suppressClick) { suppressClick = false; return; }
    const header = event.target.closest('.calendar-day');
    if (header) select(daySelection(header.dataset.date), { kind: 'day', date: header.dataset.date });
    else {
      const target = targetAt(event); if (!target) return;
      if (elements.calendarLocationType.value) run({ kind: 'draw', ranges: rectangle(target).selections.map(range => ({ ...range, location: elements.calendarLocationType.value })) });
      else select(selectBlock(target, sourceAt(event.target)), target);
    }
    calendar().tabIndex = 0; calendar().focus({ preventScroll: true });
  });
  scope.listen(calendar(), 'contextmenu', event => {
    if (!active()) return;
    const header = event.target.closest('.calendar-day');
    const target = header ? { kind: 'day', date: header.dataset.date } : targetAt(event);
    if (!target) return;
    event.preventDefault(); event.stopImmediatePropagation(); clearDrag(true);
    if (header) select(daySelection(target.date), target);
    else select(selectedAt(target) || selectBlock(target, sourceAt(event.target)), target);
    showMenu(event.clientX, event.clientY, calendar());
  }, true);
  scope.listen(document, 'pointerdown', event => { if (!menu().contains(event.target)) closeMenu(); });
  scope.listen(window, 'blur', () => { clearDrag(true); closeMenu(); });
  scope.listen(document, 'keydown', event => {
    const node = event.target instanceof Element ? event.target : null;
    if (!active() || editing(node) || event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      const handled = Boolean(drag || !menu().hidden || elements.calendarLocationType.value);
      clearDrag(true); closeMenu(true);
      elements.calendarLocationType.value = '';
      renderCalendarRinkOptions(); renderOpenSelection();
      if (handled) event.preventDefault();
      return;
    }
    const inMenu = !menu().hidden && menu().contains(node);
    if (inMenu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const items = [...menu().querySelectorAll('button:not(:disabled)')];
      const index = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus(); event.preventDefault(); return;
    }
    if (!calendar().contains(node) && !inMenu) return;
    if (event.key === 'Tab' && inMenu) { closeMenu(true); return; }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ['c', 'v'].includes(key)) {
      if (drag) return;
      event.preventDefault(); closeMenu(); perform(key === 'c' ? 'copy' : 'paste'); return;
    }
    if (event.key === 'Delete' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); closeMenu(); perform('delete'); return;
    }
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      const target = targetAt(event), header = node.closest('.calendar-day');
      if (header) select(daySelection(header.dataset.date), { kind: 'day', date: header.dataset.date });
      else if (target) select(selectedAt(target) || selectBlock(target, sourceAt(node)), target);
      const rect = node.getBoundingClientRect();
      event.preventDefault(); showMenu(rect.right, rect.bottom, node); return;
    }
    if (event.key === 'Enter' && !node.closest('button:not(.calendar-cell)')) { event.preventDefault(); perform('edit'); }
  });
  controller = {
    destroy() {
      if (destroyed) return;
      destroyed = true; cancelOpenCalendarInteraction(); scope.destroy();
      menu().replaceChildren(); controller = null;
    },
  };
  return controller;
}
