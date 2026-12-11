import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { calendarUI } from './fixtures/calendar-ui.mjs';
const p = await page();
try {
  const { d, w, api } = p, ui = calendarUI(w);
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const field = d.getElementById('calendarWeekStart');
  field.value = '2035-01-08'; field.dispatchEvent(new w.Event('change', { bubbles: true }));
  if (d.getElementById('toggleCalendarHours').textContent.includes('显示')) d.getElementById('toggleCalendarHours').click();
  ui.selectTool();
  let hit;
  d.elementsFromPoint = () => hit ? [hit] : [];
  const cell = (day, minutes) => ui.calendar.querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`);
  const pointer = (type, node, x = 100, y = 100) => {
    const event = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 7 }); node.dispatchEvent(event);
  };
  const click = (node, detail = 1) => node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail }));
  const nativeClick = node => { hit = node; pointer('pointerdown', node); pointer('pointerup', ui.calendar); click(node); };
  const begin = () => { hit = cell(1, 900); pointer('pointerdown', hit); hit = cell(1, 930); pointer('pointermove', ui.calendar, 140, 160); };
  const multi = () => {
    hit = cell(3, 780); pointer('pointerdown', hit);
    hit = cell(4, 840 - Number(hit.dataset.duration)); pointer('pointermove', ui.calendar, 140, 160);
    pointer('pointerup', ui.calendar, 140, 160); click(ui.calendar);
  };
  const selected = () => ({
    cells: [...ui.calendar.querySelectorAll('.calendar-cell.is-open-range-covered')].map(node => [node.dataset.dayIndex, node.dataset.minutes]),
    target: ui.calendar.querySelector('.calendar-paste-target')?.getAttribute('aria-label'),
    status: d.getElementById('coachOpenSelectionStatus').textContent,
  });
  nativeClick(cell(0, 720)); multi();
  const previous = selected(), business = JSON.stringify(api.owner.readScheduleState());
  assert.match(previous.status, /已选 2 个范围/); assert(previous.cells.length > 1);
  for (const cancel of ['Escape', 'pointercancel', 'lostpointercapture', 'blur']) {
    begin(); assert.notDeepEqual(selected(), previous, 'Provisional drag actually differs');
    if (cancel === 'Escape') ui.key('Escape', ui.calendar);
    else if (cancel === 'blur') w.dispatchEvent(new w.Event('blur'));
    else pointer(cancel, ui.calendar);
    assert.deepEqual(selected(), previous, `${cancel}: restores selection and paste target immediately`);
    // Native browser sequence that the old jsdom tests missed: release after
    // Escape produces a compatibility click even though no drag remains.
    pointer('pointerup', cell(1, 930), 140, 160); click(cell(1, 930));
    assert.deepEqual(selected(), previous, `${cancel}: trailing click cannot replace restored multi-day range`);
    nativeClick(cell(2, 1020)); assert.notDeepEqual(selected(), previous, 'Next independent pointer click works');
    nativeClick(cell(0, 720)); multi(); assert.deepEqual(selected(), previous);
  }
  // A cancel may produce no compatibility click. The next unrelated pointerdown
  // (including a day header excluded from the drag handler) must end suppression.
  begin(); ui.key('Escape', ui.calendar);
  const header = ui.calendar.querySelector('.calendar-day[data-date="2035-01-09"]');
  pointer('pointerdown', header); click(header);
  assert.match(selected().status, /2035-01-09/);
  nativeClick(cell(0, 720)); multi();
  begin(); ui.key('Escape', ui.calendar); click(cell(2, 1020), 0);
  assert.match(selected().status, /2035-01-10 17:00/, 'Keyboard/programmatic click is not a cancelled physical click');
  nativeClick(cell(0, 720)); multi(); begin();
  api.app.initializeCoachApp().destroy(); api.app.initializeCoachApp();
  field.value = '2035-01-08'; field.dispatchEvent(new w.Event('change', { bubbles: true }));
  click(cell(2, 1020), 0);
  assert.match(selected().status, /2035-01-10 17:00/, 'Reinitialization has no pending cancelled click');
  assert.equal(JSON.stringify(api.owner.readScheduleState()), business, 'All sequences remain selection-only');
  assert.deepEqual(p.errors, []);
  console.log('Cancelled gesture PASS: down/move/Escape/up/native click, repeated cancel/pointercancel/lostcapture/blur, restored selection+target, independent pointer/header/keyboard clicks and destroy/reinit; zero business writes. NO native browser claim.');
} finally { p.dom.window.close(); }
