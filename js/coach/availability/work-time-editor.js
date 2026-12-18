import { renderFeedbackText } from './feedback-view.js';
import { h, renderInto, unmountFrom } from '../../ui/react.js';
import { openSelectionRanges } from './calendar-selection.js';
import { openCalendarDeleteDialog } from './calendar-delete-dialog.js';
import { coachCanManage } from "../service-controller.js";
import { coachAuthorizedRinks } from "../profile/rink-directory.js";
import { createControlScope } from "../../ui/control-lifecycle.js";
import { getPlanningScope } from './planner-state.js';
import { ensureEditingRange } from './editing-range.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readProfileState } from "../../core/state.js";
import { changeCalendarAvailability, changeWorkTimeRange } from "./actions.js";

let controller = null;
let editing = null;
export function openWorkTimeEditor(target, deleting = false) {
  if (!coachCanManage() || !ensureEditingRange() || !target) return;
  const { day, range, scope } = target;
  editing = target;
  renderInto(elements.coachWorkTimeTitle, range ? '编辑开放时段' : '添加开放时段');
  renderInto(elements.coachWorkTimeDate, target.label);
  renderInto(elements.coachWorkTimeNote, scope.mode === 'dates' ? '仅修改当前日期；已有预约不变，保存后发布。' : '按生效日期每周重复；已有预约、单日特殊安排和锁定时段不变。保存后发布。');
  const step = 1;
  for (const input of [elements.coachWorkTimeStart, elements.coachWorkTimeEnd]) input.step = String(step * 60);
  elements.coachWorkTimeStart.value = range?.start || '09:00';
  elements.coachWorkTimeEnd.type = range?.end === '24:00' ? 'text' : 'time';
  elements.coachWorkTimeEnd.value = range?.end || '10:00';
  const authorized = coachAuthorizedRinks(readProfileState(currentCoachId).saved.servedRinks);
  renderInto(elements.coachWorkTimeLocation, [...new Set([...(authorized.length ? ['Any served rink'] : []), ...authorized, 'Zoom', ...(range ? [range.location] : [])])].map(location =>
    h('option', { key: location, value: location }, location === 'Any served rink' ? '不限冰场' : location)));
  document.getElementById('coachWorkTimeMemo').value = range?.note || '';
  document.getElementById('coachWorkTimeMemo').closest('details').open = false;
  elements.coachWorkTimeLocation.value = range?.location || elements.coachWorkTimeLocation.options[0].value;
  elements.deleteCoachWorkTime.hidden = !range;
  renderFeedbackText(elements.coachWorkTimeMessage, deleting ? '确认删除此开放时段？已有预约保持不变。' : '');
  elements.coachWorkTimeDialog.showModal();
  if (deleting) elements.deleteCoachWorkTime.focus();
}
// One dialog owns its local inputs for an entire explicit selection. The
// existing atomic paste kernel replaces the footprint, retaining bookings and
// refusing protected rests/locks; no second editing draft or business rules.
export function openWorkTimeSelectionEditor(selection) {
  const selections = openSelectionRanges(selection).map(row => ({ ...row }));
  if (!selections.length) return;
  const first = selections[0];
  const target = { day: { date: first.date }, scope: getPlanningScope(), label: selections.map(row => `${row.date} ${row.start}–${row.end}`).join('；') };
  openWorkTimeEditor(target);
  if (!editing) return;
  editing = { ...target, selections };
  renderInto(elements.coachWorkTimeTitle, '设置选区开放时间');
  renderInto(elements.coachWorkTimeNote, '替换所选范围内的开放安排；已有预约保持不变，休息和锁定占用会检查冲突。保存后发布。');
  elements.coachWorkTimeStart.value = selection.start;
  elements.coachWorkTimeEnd.type = selection.end === '24:00' ? 'text' : 'time';
  elements.coachWorkTimeEnd.value = selection.end;
  const locations = [...new Set((selection.ranges || []).map(row => row.location))];
  if (locations.length === 1) elements.coachWorkTimeLocation.value = locations[0];
  elements.deleteCoachWorkTime.hidden = !(selection.ranges || []).length;
}
function confirmEdit(next) {
  if (!editing) return;
  if (editing.selections && next) {
    const ranges = editing.selections.map(row => ({ date: row.date, ...next }));
    const footprint = [...editing.selections, ...ranges].map(({ date, start, end }) => ({ date, start, end }));
    const anchor = footprint.slice().sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0];
    const result = changeCalendarAvailability({ kind: 'paste', scope: editing.scope,
      clipboard: { version: 2, anchor: { date: anchor.date, start: anchor.start }, footprint, ranges },
      target: { date: anchor.date, start: anchor.start } });
    if (!result.ok) renderFeedbackText(elements.coachWorkTimeMessage, result.message);
    else elements.coachWorkTimeDialog.close();
    return;
  }
  const error = changeWorkTimeRange(editing.day, editing.range, next, editing.scope);
  if (error) renderFeedbackText(elements.coachWorkTimeMessage, error);
  else elements.coachWorkTimeDialog.close();
}
export function initializeWorkTimeEditor() {
  if (controller) return controller;
  const scope = createControlScope();
  let destroyed = false;
  scope.listen(elements.cancelCoachWorkTime, 'click', () => elements.coachWorkTimeDialog.close());
  scope.listen(elements.coachWorkTimeDialog, 'close', () => { editing = null; });
  scope.listen(elements.deleteCoachWorkTime, 'click', () => {
    if (!editing) return;
    const ranges = editing.selections || (editing.range ? [{ ...editing.range, date: editing.day.date }] : []);
    elements.coachWorkTimeDialog.close();
    openCalendarDeleteDialog(ranges, elements.dragCalendar);
  });
  scope.listen(elements.coachWorkTimeForm, 'submit', (event) => {
    event.preventDefault();
    confirmEdit({ start: elements.coachWorkTimeStart.value, end: elements.coachWorkTimeEnd.value, location: elements.coachWorkTimeLocation.value, note: document.getElementById('coachWorkTimeMemo').value.trim() });
  });
  controller = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scope.destroy();
      editing = null;
      for (const root of [elements.coachWorkTimeLocation, elements.coachWorkTimeTitle, elements.coachWorkTimeDate, elements.coachWorkTimeNote, elements.coachWorkTimeMessage]) unmountFrom(root);
      if (elements.coachWorkTimeDialog.open) elements.coachWorkTimeDialog.close();
      controller = null;
    },
  };
  return controller;
}
