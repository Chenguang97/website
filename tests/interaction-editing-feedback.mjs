import assert from 'node:assert/strict';
import fs from 'node:fs';
import { page } from './coach-editor-support/page.mjs';
import { calendarUI } from './fixtures/calendar-ui.mjs';

// Computed CSS + actual role events, not synthetic pixel measurements. The host
// verifier owns native hit-testing and narrow-viewport geometry assertions.
const p = await page();
try {
  const { d, w, api } = p, ui = calendarUI(w);
  const style = d.createElement('style');
  style.textContent = fs.readFileSync('css/coach-profile.css', 'utf8');
  d.head.append(style);
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const week = d.getElementById('calendarWeekStart');
  week.value = '2035-01-08';
  week.dispatchEvent(new w.Event('change', { bubbles: true }));
  ui.selectTool();
  const row = d.querySelector('.coach-calendar-feedback-row');
  const selection = d.getElementById('coachOpenSelectionStatus');
  const message = d.getElementById('coachOpenOperationMessage');
  const snapshot = JSON.stringify(api.owner.readScheduleState());
  const outOfFlow = phase => {
    assert.equal(w.getComputedStyle(row).position, 'fixed', `${phase}: status must not enter grid flow`);
    assert.equal(w.getComputedStyle(row).pointerEvents, 'none', `${phase}: feedback must not intercept the gesture`);
  };
  outOfFlow('initial');
  // Real error remains visible and announced; it must not reserve or release a
  // row above the calendar when pointerdown clears it for a new gesture.
  ui.key('v', ui.calendar, { ctrlKey: true });
  assert.equal(message.hidden, false);
  assert.equal(message.dataset.tone, 'error');
  assert.match(message.textContent, /复制/);
  assert.equal(message.getAttribute('aria-live'), 'polite');
  outOfFlow('error');
  let hit;
  d.elementsFromPoint = () => hit ? [hit] : [];
  const cell = (day, minutes) => ui.calendar.querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`);
  const pointer = (type, target, x, y) => target.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
  const begin = () => { hit = cell(3, 780); assert(hit); pointer('pointerdown', hit, 100, 100); };
  const move = () => { hit = cell(4, 840); assert(hit); pointer('pointermove', ui.calendar, 200, 150); };
  begin(); assert.equal(message.hidden, true); outOfFlow('clear previous error');
  move(); assert.equal(selection.hidden, false); assert.match(selection.textContent, /已选 2 个范围/); outOfFlow('first selection');
  pointer('pointerup', ui.calendar, 200, 150);
  ui.calendar.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const selectedText = selection.textContent;
  ui.context(cell(4, 810));
  assert.equal(selection.textContent, selectedText, 'Right click inside selection preserves complete range');
  ui.key('Escape', ui.action('edit'));
  begin(); move(); outOfFlow('repeat selection');
  pointer('pointercancel', ui.calendar, 200, 150);
  assert.equal(selection.textContent, selectedText, 'Cancel restores prior selection');
  outOfFlow('cancel restore');
  ui.key('c', ui.calendar, { ctrlKey: true });
  assert.equal(message.hidden, false); assert.match(message.textContent, /已复制/);
  outOfFlow('copy notice');
  await new Promise(resolve => setTimeout(resolve, 2100));
  assert.equal(message.hidden, true, 'Existing success notice expiry remains functional');
  outOfFlow('notice expiry');
  assert.equal(JSON.stringify(api.owner.readScheduleState()), snapshot, 'Selection, cancelled gesture and copy are zero business writes');
  assert.deepEqual(p.errors, []);
  console.log('Feedback PASS: computed out-of-flow/non-hit-target through error/first+repeat selection/cancel/context/copy/expiry; real messages/aria-live and zero business writes retained. NO native geometry claim.');
} finally { p.dom.window.close(); }
