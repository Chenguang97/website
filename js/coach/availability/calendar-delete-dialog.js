import { renderFeedbackText } from './feedback-view.js';
import { renderInto, unmountFrom } from '../../ui/react.js';
import { coachElements as elements } from '../../dom/coach-elements.js';
import { changeCalendarAvailability } from './actions.js';
import { getPlanningScope } from './planner-state.js';
import { showCalendarFeedback } from './status.js';
import { weekdayOf } from '../../domain/availability-timetable.mjs';

let pending = null;
export function calendarDeleteCommand(ranges) {
  const scope = getPlanningScope();
  return { kind: 'delete', mode: scope.mode === 'weekly' ? 'weekly-from' : 'once',
    scope, ranges: ranges.map(({ date, start, end }) => ({ date, start, end })) };
}
const dateLabel = date => { const [year, month, day] = date.split('-'); return `${year}年${Number(month)}月${Number(day)}日`; };
function message(text = '') {
  renderFeedbackText(elements.coachCalendarDeleteMessage, text);
  elements.coachCalendarDeleteMessage.hidden = !text;
}
export function openCalendarDeleteDialog(ranges, returnFocus) {
  const command = calendarDeleteCommand(ranges);
  const check = changeCalendarAvailability(command, { preflight: true });
  if (!check.ok) { showCalendarFeedback(check.message, true); return check; }
  pending = { command, basis: check.basis, returnFocus };
  const weekly = command.mode === 'weekly-from';
  renderInto(elements.coachCalendarDeleteSelection, command.ranges.map(range => weekly
    ? `自${dateLabel(range.date)}起，删除每周${'一二三四五六日'[weekdayOf(range.date)]}${range.start}–${range.end}的开放时段。`
    : `删除${dateLabel(range.date)} ${range.start}–${range.end}的开放时段。`).join('；'));
  renderInto(elements.coachCalendarDeleteImpact, weekly
    ? `${command.scope.end ? `有效至${dateLabel(command.scope.end)}（含）。` : ''}如需仅删除该日期的时段，请先切换至「自由安排」。`
    : '仅调整所选具体日期，不影响每周规则及其他日期。');
  message();
  elements.coachCalendarDeleteDialog.showModal();
  elements.cancelCoachCalendarDelete.focus();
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
  scope.listen(elements.coachCalendarDeleteDialog, 'cancel', event => { event.preventDefault(); closeCalendarDeleteDialog(); });
  scope.listen(elements.coachCalendarDeleteDialog, 'close', () => { if (!elements.coachCalendarDeleteDialog.open) pending = null; });
  scope.listen(elements.coachCalendarDeleteForm, 'submit', event => {
    event.preventDefault();
    if (!pending) return;
    const result = changeCalendarAvailability(pending.command, { basis: pending.basis });
    if (!result.ok) { message(result.message); return; }
    closeCalendarDeleteDialog();
    showCalendarFeedback(result.changed ? '已删除开放时段；已有预约不变，仍需保存。' : '没有需要修改的开放时段。');
  });
  scope.add(() => { for (const root of [elements.coachCalendarDeleteSelection, elements.coachCalendarDeleteImpact, elements.coachCalendarDeleteMessage]) unmountFrom(root); pending = null; if (elements.coachCalendarDeleteDialog.open) elements.coachCalendarDeleteDialog.close(); });
}
