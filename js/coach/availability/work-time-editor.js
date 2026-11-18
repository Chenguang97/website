import { coachCanManage } from "../service-controller.js";
import { coachAuthorizedRinks } from "../profile/rink-directory.js";
import { createControlScope } from "../../ui/control-lifecycle.js";
import { ensureEditingRange } from './editing-range.js';
import { coachElements as elements } from "../../dom/coach-elements.js";
import { currentCoachId } from "../../core/config.js";
import { readProfileState } from "../../core/state.js";
import { changeWorkTimeRange } from "./actions.js";

let controller = null;
let editing = null;
export function openWorkTimeEditor(target, deleting = false) {
  if (!coachCanManage() || !ensureEditingRange() || !target) return;
  const { day, range, scope } = target;
  editing = target;
  elements.coachWorkTimeTitle.textContent = range ? '编辑开放时段' : '添加开放时段';
  elements.coachWorkTimeDate.textContent = target.label;
  elements.coachWorkTimeNote.textContent = editing.scope.mode === 'weekly' ? '按上方生效日期每周重复，保留已有预约、单日特殊安排和锁定时段。确认后仍需「保存更改」。' : '仅调整所选日期，保留已有预约。确认后仍需「保存更改」。';
  const step = 1;
  for (const input of [elements.coachWorkTimeStart, elements.coachWorkTimeEnd]) input.step = String(step * 60);
  elements.coachWorkTimeStart.value = range?.start || '09:00';
  elements.coachWorkTimeEnd.type = range?.end === '24:00' ? 'text' : 'time';
  elements.coachWorkTimeEnd.value = range?.end || '10:00';
  const authorized = coachAuthorizedRinks(readProfileState(currentCoachId).saved.servedRinks);
  elements.coachWorkTimeLocation.replaceChildren(...[...new Set([...(authorized.length ? ['Any served rink'] : []), ...authorized, 'Zoom', ...(range ? [range.location] : [])])].map((location) => {
    const option = document.createElement('option');
    option.value = location;
    option.textContent = location === 'Any served rink' ? '不限冰场' : location;
    return option;
  }));
  document.getElementById('coachWorkTimeMemo').value = range?.note || '';
  document.getElementById('coachWorkTimeMemo').closest('details').open = false;
  elements.coachWorkTimeLocation.value = range?.location || elements.coachWorkTimeLocation.options[0].value;
  elements.deleteCoachWorkTime.hidden = !range;
  elements.coachWorkTimeMessage.textContent = deleting ? '确认删除此开放时段？已有预约保持不变。' : '';
  elements.coachWorkTimeDialog.showModal();
  if (deleting) elements.deleteCoachWorkTime.focus();
}
function confirmEdit(next) {
  if (!editing) return;
  const error = changeWorkTimeRange(editing.day, editing.range, next, editing.scope);
  if (error) elements.coachWorkTimeMessage.textContent = error;
  else elements.coachWorkTimeDialog.close();
}
export function initializeWorkTimeEditor() {
  if (controller) return controller;
  const scope = createControlScope();
  let destroyed = false;
  scope.listen(elements.cancelCoachWorkTime, 'click', () => elements.coachWorkTimeDialog.close());
  scope.listen(elements.coachWorkTimeDialog, 'close', () => { editing = null; });
  scope.listen(elements.deleteCoachWorkTime, 'click', () => { if (editing?.range) confirmEdit(null); });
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
      if (elements.coachWorkTimeDialog.open) elements.coachWorkTimeDialog.close();
      controller = null;
    },
  };
  return controller;
}
