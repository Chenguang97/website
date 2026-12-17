import { positionViewportLayer } from '../../ui/anchored-position.js';
import { createControlScope } from '../../ui/control-lifecycle.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { currentCoachId } from '../../core/config.js';
import { readAvailabilityHistory } from '../../core/state.js';
import { copyCoachAvailabilitySelection } from '../../core/availability-operations.js';
import { addDaysIso } from '../../core/utils-data.js';
import { minuteOf, timeOf } from '../../domain/calendar-primitives.mjs';
import { selectOpenRange } from '../../domain/open-availability-operations.mjs';
import { resolveWorkTimeTarget } from './work-time-model.js';
import { openWorkTimeEditor, openWorkTimeSelectionEditor } from './work-time-editor.js';
import { ensureEditingRange } from './editing-range.js';
import { getPlanningScope } from './planner-state.js';
import { changeCalendarAvailability } from './actions.js';
import { undoAvailabilityChange, redoAvailabilityChange } from './undo.js';
import { clearCalendarFeedback, showCalendarFeedback } from './status.js';
import { renderCalendarRinkOptions } from './render.js';
import { visibleOpenRanges, renderOpenSelection } from './open-block-render.js';
import { getOpenClipboard, setOpenClipboard, getOpenSelection, setOpenSelection, getOpenPasteTarget, setOpenPasteTarget, openSelectionRanges } from './calendar-selection.js';
import { openCalendarDeleteDialog, bindCalendarDeleteDialog, closeCalendarDeleteDialog, calendarDeleteCommand } from './calendar-delete-dialog.js';

let controller = null;
let drag = null;
let suppressClick = false;
let cancelledGestureClick = false;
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
// Native cell titles ("不可预约" etc.) would surface above the open menu while
// the pointer rests where it was right-clicked. Park them while it is open.
function muteCalendarTitles() {
  for (const node of calendar().querySelectorAll('[title]')) {
    node.dataset.menuTitle = node.getAttribute('title');
    node.removeAttribute('title');
  }
}
function restoreCalendarTitles() {
  for (const node of calendar().querySelectorAll('[data-menu-title]')) {
    if (!node.hasAttribute('title')) node.setAttribute('title', node.dataset.menuTitle);
    delete node.dataset.menuTitle;
  }
}
function closeMenu(focus = false) {
  restoreCalendarTitles();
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
  const clipboard = getOpenClipboard();
  const selected = getOpenSelection();
  const selection = openSelectionRanges(selected)[0];
  const selectionTarget = selection && { date: selection.date, minutes: minuteOf(selection.start) };
  const target = selected?.selections ? selectionTarget : getOpenPasteTarget() || selectionTarget;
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
    if (selected?.kind === 'range' && !selected.selections && selected.ranges.length === 1 && openSelectionRanges(selected).length === 1
        && selected.start === selected.ranges[0].start && selected.end === selected.ranges[0].end) openWorkTimeEditor(resolveWorkTimeTarget(selected.ranges[0].date, undefined, selected.ranges[0]));
    else if (selected) openWorkTimeSelectionEditor(selected);
  } else if (action === 'undo') undoAvailabilityChange();
  else if (action === 'redo') redoAvailabilityChange();
}
function showMenu(x, y, focusNode) {
  closeMenu();
  menuReturnFocus = focusNode;
  menuScope = createControlScope();
  menu().replaceChildren();
  const tooltip = document.createElement('div');
  tooltip.id = 'coachCalendarActionTooltip';
  tooltip.className = 'coach-calendar-action-tooltip';
  tooltip.setAttribute('role', 'tooltip'); tooltip.hidden = true;
  document.body.append(tooltip);
  menuScope.add(() => tooltip.remove());
  let hoveredReason = null, focusedReason = null;
  function updateExplanation() {
    const current = hoveredReason || focusedReason;
    if (!current) { tooltip.hidden = true; return; }
    explain(current.button, current.reason);
  }
  function explain(button, reason) {
    tooltip.textContent = reason; tooltip.hidden = false;
    positionViewportLayer({ anchor: button, panel: tooltip, gap: 4 });
  }
  const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
  function item(label, action, reason = '', shortcut = '', hint = '') {
    const button = document.createElement('button');
    button.type = 'button'; button.setAttribute('role', 'menuitem');
    button.dataset.calendarAction = action;
    const caption = document.createElement('span');
    caption.className = 'coach-open-menu-label'; caption.textContent = label; button.append(caption);
    if (shortcut) {
      const hint = document.createElement('kbd'); hint.className = 'coach-open-menu-shortcut';
      // macOS orders modifier glyphs ⌃⌥⇧⌘ before the key: Shift+Z reads ⇧⌘Z.
      const macShortcut = shortcut.startsWith('Shift+') ? `⇧⌘${shortcut.slice(6)}` : `⌘${shortcut}`;
      hint.textContent = shortcut === 'Delete' ? (mac ? '⌫' : 'Delete') : mac ? macShortcut : `Ctrl+${shortcut}`;
      hint.setAttribute('aria-hidden', 'true'); button.append(hint);
      button.setAttribute('aria-keyshortcuts', shortcut === 'Delete' ? 'Delete Backspace' : `${mac ? 'Meta' : 'Control'}+${shortcut}`);
    }
    button.tabIndex = -1;
    button.setAttribute('aria-disabled', String(Boolean(reason)));
    const explanation = hint ? `${hint}${reason ? ` ${reason}` : ''}` : reason;
    if (explanation) {
      button.setAttribute('aria-describedby', tooltip.id);
      menuScope.listen(button, 'mouseenter', () => { hoveredReason = { button, reason: explanation }; updateExplanation(); });
      menuScope.listen(button, 'mouseleave', () => { hoveredReason = null; updateExplanation(); });
      menuScope.listen(button, 'focus', () => { focusedReason = { button, reason: explanation }; updateExplanation(); });
      menuScope.listen(button, 'blur', () => { focusedReason = null; updateExplanation(); });
    }
    menuScope.listen(button, 'focus', () => {
      for (const item of menu().querySelectorAll('button')) item.tabIndex = item === button ? 0 : -1;
    });
    menuScope.listen(button, 'click', event => {
      if (reason) { event.preventDefault(); explain(button, reason); return; }
      closeMenu(true); perform(action);
    });
    menuScope.listen(button, 'keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); event.stopPropagation();
        if (reason) explain(button, reason);
        else button.click();
      }
    });
    menu().append(button);
  }
  const selected = getOpenSelection(), selections = openSelectionRanges(selected);
  const copying = copyCoachAvailabilitySelection(currentCoachId, selections);
  const command = pasteCommand();
  const pasting = command ? changeCalendarAvailability(command, { preflight: true }) : { message: '先复制选区，再单击目标时间格。' };
  const deleting = changeCalendarAvailability(calendarDeleteCommand(selections), { preflight: true });
  const history = readAvailabilityHistory();
  item('编辑', 'edit', copying.ok ? '' : '请先选择有效时段。');
  item('复制', 'copy', copying.ok ? '' : copying.message, 'C');
  item('粘贴', 'paste', pasting.ok ? '' : pasting.message, 'V');
  item('删除', 'delete', deleting.ok ? '' : deleting.message, 'Delete');
  item('撤销', 'undo', history.canUndo ? '' : '没有可撤销的开放时间修改。', 'Z');
  item('重做', 'redo', history.canRedo ? '' : '没有可重做的开放时间修改。', 'Shift+Z', '恢复上一步撤销的操作。');
  menu().querySelector('[data-calendar-action="redo"]').title = '恢复上一步撤销的操作。';
  menu().hidden = false;
  muteCalendarTitles();
  // Context-menu coordinates are viewport pixels, just like a DOM anchor rect.
  // A zero-size virtual anchor lets the shared owner convert them to CSS insets.
  const pointerAnchor = { getBoundingClientRect: () => ({ left: x, top: y, bottom: y }) };
  positionViewportLayer({ anchor: pointerAnchor, panel: menu() });
  (menu().querySelector('button[aria-disabled="false"]') || menu().querySelector('button'))?.focus();
}
function clearDrag(restore = false) {
  if (!drag) return;
  const operation = drag; drag = null;
  // Escape/blur can end our drag before the browser releases the button and
  // dispatches its compatibility click. Keep only that gesture tail inert.
  if (restore) cancelledGestureClick = true;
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
  // A fresh pointerdown is an independent action, including day headers or
  // controls excluded from the drag handler. No timeout can swallow it.
  scope.listen(document, 'pointerdown', () => { cancelledGestureClick = false; }, true);
  scope.listen(calendar(), 'pointerdown', event => {
    if (!active() || event.button !== 0 || event.target.closest('.planning-calendar-block, .calendar-day')) return;
    // Touch drags scroll the calendar (touch-action: pan-x pan-y); a tap still
    // reaches the click handler, which selects or draws that single cell.
    if (event.pointerType === 'touch') return;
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
    if (cancelledGestureClick) {
      cancelledGestureClick = false;
      // Keyboard/programmatic activation has no physical gesture tail.
      if (event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    }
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
    else if (!selectedAt(target)) select(selectBlock(target, sourceAt(event.target)), target);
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
      const items = [...menu().querySelectorAll('button')];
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
    // Mac keyboards label Backspace as "delete"; both keys open the same confirmation.
    if ((event.key === 'Delete' || event.key === 'Backspace') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); closeMenu(); perform('delete'); return;
    }
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      const target = targetAt(event), header = node.closest('.calendar-day');
      if (header) select(daySelection(header.dataset.date), { kind: 'day', date: header.dataset.date });
      else if (target && !selectedAt(target)) select(selectBlock(target, sourceAt(node)), target);
      const rect = node.getBoundingClientRect();
      event.preventDefault(); showMenu(rect.right, rect.bottom, node); return;
    }
    if (event.key === 'Enter' && !node.closest('button:not(.calendar-cell)')) { event.preventDefault(); perform('edit'); }
  });
  controller = {
    destroy() {
      if (destroyed) return;
      destroyed = true; cancelOpenCalendarInteraction(); scope.destroy();
      cancelledGestureClick = false; suppressClick = false;
      menu().replaceChildren(); controller = null;
    },
  };
  return controller;
}
