import { renderAvailabilityStatus, showFormMessage, showCalendarFeedback } from './status.js';
import { renderDragCalendar } from './render.js';
import { renderExceptionDragCalendar } from '../bookings/calendar-render.js';
import { undoAvailabilityDraft, redoAvailabilityDraft, getSchedulingConfig } from '../../core/state.js';
import { renderWorkTimetable, resetSchedulingSettingsEditor } from './planner-render.js';

function restore(change, label) {
  const previousConfig = JSON.stringify(getSchedulingConfig());
  const result = change();
  // Nothing to undo/redo is a no-op (the menu explains it); only real failures report.
  if (!result.ok && result.reason === 'empty') return result;
  if (!result.ok) {
    showCalendarFeedback(result.message || `没有可${label}的修改`, true);
    return result;
  }
  if (JSON.stringify(getSchedulingConfig()) !== previousConfig) resetSchedulingSettingsEditor();
  else renderWorkTimetable();
  renderDragCalendar();
  renderExceptionDragCalendar();
  renderAvailabilityStatus();
  showFormMessage('');
  showCalendarFeedback(`已${label}`);
  return result;
}
export function undoAvailabilityChange() { return restore(undoAvailabilityDraft, '撤销'); }
export function redoAvailabilityChange() { return restore(redoAvailabilityDraft, '重做'); }

export function handleAvailabilityUndoKeydown(event, cancelInteraction) {
  const node = event.target instanceof Element ? event.target : null;
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
  if (document.documentElement.dataset.activeCoachPanel !== 'availabilityPanel') return;
  if (document.querySelector('dialog[open]') || node?.closest('input, textarea, select, [role="textbox"], [contenteditable]') || node?.isContentEditable) return;
  const key = event.key.toLowerCase();
  if (key === 'z') {
    cancelInteraction?.();
    event.preventDefault();
    if (event.shiftKey) redoAvailabilityChange();
    else undoAvailabilityChange();
  } else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) {
    cancelInteraction?.();
    event.preventDefault();
    redoAvailabilityChange();
  }
}
