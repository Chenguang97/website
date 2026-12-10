import { coachElements as elements } from '../../dom/coach-elements.js';
import { changeCalendarAvailability } from './actions.js';
import { getPlanningScope } from './planner-state.js';
import { showCalendarFeedback } from './status.js';

let pending = null;
function mode() { return elements.coachCalendarDeleteForm.querySelector('[name="calendarDeleteMode"]:checked').value; }
function command() { return { kind: 'delete', mode: mode(), ranges: pending.ranges }; }
function message(text = '') {
  elements.coachCalendarDeleteMessage.textContent = text;
  elements.coachCalendarDeleteMessage.hidden = !text;
}
function describe() {
  elements.coachCalendarDeleteImpact.textContent = mode() === 'once'
    ? '仅关闭列出的具体日期与时间，不改变其它日期的每周安排。'
    : '从各自选中日期起，关闭对应星期和重叠的时间子段；过去及其它时段保持不变。';
}
export function openCalendarDeleteDialog(ranges, returnFocus) {
  const copied = ranges.map(({ date, start, end }) => ({ date, start, end }));
  const check = changeCalendarAvailability({ kind: 'delete', mode: 'once', ranges: copied }, { preflight: true });
  if (!check.ok) { showCalendarFeedback(check.message, true); return check; }
  const weeklyChoice = elements.coachCalendarDeleteForm.querySelector('[value="weekly-from"]');
  weeklyChoice.disabled = getPlanningScope().mode === 'dates';
  weeklyChoice.closest('label').hidden = weeklyChoice.disabled;
  pending = { ranges: copied, basis: check.basis, returnFocus };
  elements.coachCalendarDeleteForm.querySelector('[value="once"]').checked = true;
  elements.coachCalendarDeleteSelection.textContent = copied.map(range => `${range.date} 周${'日一二三四五六'[new Date(`${range.date}T12:00:00Z`).getUTCDay()]} ${range.start}–${range.end}`).join('；');
  message(); describe();
  elements.coachCalendarDeleteDialog.showModal();
  elements.coachCalendarDeleteForm.querySelector('[value="once"]').focus();
  return check;
}
export function closeCalendarDeleteDialog() {
  const focus = pending?.returnFocus;
  pending = null;
  if (elements.coachCalendarDeleteDialog.open) elements.coachCalendarDeleteDialog.close();
  if (focus?.isConnected) focus.focus({ preventScroll: true });
}
export function bindCalendarDeleteDialog(scope) {
  scope.listen(elements.cancelCoachCalendarDelete, 'click', closeCalendarDeleteDialog);
  scope.listen(elements.coachCalendarDeleteDialog, 'cancel', event => {
    event.preventDefault(); closeCalendarDeleteDialog();
  });
  scope.listen(elements.coachCalendarDeleteDialog, 'close', () => {
    if (!elements.coachCalendarDeleteDialog.open) pending = null;
  });
  scope.listen(elements.coachCalendarDeleteForm, 'change', () => { describe(); message(); });
  scope.listen(elements.coachCalendarDeleteForm, 'submit', event => {
    event.preventDefault();
    if (!pending) return;
    const result = changeCalendarAvailability(command(), { basis: pending.basis });
    if (!result.ok) { message(result.message); return; }
    closeCalendarDeleteDialog();
    showCalendarFeedback(result.changed ? '已删除开放时段；已有预约不变，仍需保存。' : '没有需要修改的开放时段。');
  });
  scope.add(() => {
    pending = null;
    if (elements.coachCalendarDeleteDialog.open) elements.coachCalendarDeleteDialog.close();
  });
}
