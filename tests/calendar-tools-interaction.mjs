import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/coach-entry.js';
    export { fixture, readScheduleState, readAvailabilityHistory, readAvailabilityChanges, publishAvailabilityDraft } from './js/core/state.js';
    export { renderCoachPage } from './js/coach/render.js';
    export { getOpenSelection, getOpenPasteTarget, getOpenClipboard } from './js/coach/availability/calendar-selection.js';
    export { initializeOpenCalendarOperations } from './js/coach/availability/calendar-operations.js';
    export { initializeCoachApp } from './js/coach/app.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'calendarTest',
})).outputFiles[0].text;
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://calendar.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ['2035-01-01T06:00:00-07:00'])); }
      static now() { return new NativeDate('2035-01-01T06:00:00-07:00').getTime(); }
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.confirm = () => true;
  },
});
try {
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w); w.eval(source); await w.calendarTest.ready;
  const api = w.calendarTest;
  const date = '2035-01-01';
  const booking = { id: 'confirmed', coachId: 'maya', date, start: '11:07', end: '11:39', location: 'Zoom', booked: true, status: 'Booked', lessonPrice: 127, unknown: { retain: true } };
  const open = { id: 'open', coachId: 'maya', date, start: '09:07', end: '10:13', location: 'Zoom', note: '保留备注', booked: false };
  api.fixture.installDraftSlots([open, booking]);
  api.fixture.installDraftPlanning({ ...api.readScheduleState().scheduling, locks: [], blocks: [], templates: [], dateOverrides: [] });
  assert.equal(api.publishAvailabilityDraft().ok, true);
  const protectedBooking = JSON.stringify(api.readScheduleState().slots.find(row => row.id === booking.id));
  api.fixture.clearHistory();
  const field = (id, value) => { const node = d.getElementById(id); node.value = value; node.dispatchEvent(new w.Event('change', { bubbles: true })); };
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  field('calendarWeekStart', date); field('coachPlannerFrom', date); field('coachPlannerTo', '2035-01-31'); field('coachPlannerScope', 'dates');
  api.renderCoachPage();
  const calendar = d.getElementById('dragCalendar');
  const tool = () => d.getElementById('calendarLocationType');
  const button = value => [...d.querySelectorAll('#calendarRinkOptions button')].find(node => node.dataset.rink === value);
  const cell = (day, minutes) => calendar.querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`);
  const state = () => JSON.stringify({ slots: api.readScheduleState().slots, scheduling: api.readScheduleState().scheduling });
  const published = () => JSON.stringify(api.readScheduleState().publishedSlots);
  const storage = () => JSON.stringify({ ...w.localStorage });
  const key = (key, node = calendar, extra = {}) => {
    const event = new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    node.dispatchEvent(event); return event;
  };
  let hit = null;
  d.elementsFromPoint = () => hit ? [hit] : [];
  const pointer = (type, node, x, y) => node.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
  const gesture = (from, until) => {
    hit = from; pointer('pointerdown', from, 10, 10);
    hit = until; pointer('pointermove', calendar, 30, 40);
    pointer('pointerup', calendar, 30, 40);
    calendar.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    hit = null;
  };
  const context = node => {
    hit = node;
    node.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    hit = null;
    return d.getElementById('coachOpenContextMenu');
  };
  const menuAction = action => d.querySelector(`#coachOpenContextMenu [data-calendar-action="${action}"]`);
  assert.equal(tool().value, ''); assert.equal(button('').getAttribute('aria-pressed'), 'true');
  assert.equal(d.querySelector('#coachOpenActions'), null);
  assert.equal(d.querySelector('#calendarUnavailableTool'), null);
  const pristine = state(), initialStorage = storage(), initialPublished = published();
  gesture(cell(0, 540), cell(1, 600));
  assert.equal(state(), pristine, 'Select gesture has zero business changes');
  assert.equal(api.getOpenSelection().selections.length, 2, 'Selection spans days without editing them');
  assert.equal(api.readAvailabilityHistory().canUndo, false);
  assert.equal(storage(), initialStorage);
  assert.equal(api.getOpenPasteTarget(), null, 'Dragging does not silently choose a paste destination');
  button('Zoom').click();
  hit = cell(0, 780); pointer('pointerdown', hit, 10, 10);
  field('coachPlannerTo', '2035-01-30');
  pointer('pointerup', calendar, 10, 10);
  calendar.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); hit = null;
  assert.equal(state(), pristine, 'A gesture captured under an older editing scope must not commit');
  assert.match(d.getElementById('coachOpenOperationMessage').textContent, /编辑范围已变化/);
  field('coachPlannerTo', '2035-01-31');
  button('Any served rink').click(); assert.equal(tool().value, 'Any served rink');
  button('Any served rink').click(); assert.equal(tool().value, 'Any served rink', 'Clicking a paint tool again keeps it active');
  button('Zoom').click();
  gesture(cell(0, 780), cell(1, 810));
  assert.equal(tool().value, 'Zoom', 'Multi-day paint stays active');
  assert.equal(api.readAvailabilityHistory().canUndo, true);
  const painted = state(); assert.notEqual(painted, pristine);
  assert.equal(published(), initialPublished);
  assert.equal(storage(), initialStorage, 'Drawing remains unpublished');
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine, 'One undo restores the entire multi-day gesture');
  assert.equal(api.readAvailabilityHistory().canUndo, false, 'Gesture used exactly one history entry');
  assert.equal(api.readAvailabilityHistory().canRedo, true);
  key('z', calendar, { ctrlKey: true, shiftKey: true }); assert.equal(state(), painted);
  key('z', calendar, { ctrlKey: true }); key('y', calendar, { ctrlKey: true }); assert.equal(state(), painted);
  key('z', calendar, { metaKey: true }); assert.equal(state(), pristine);
  const input = d.getElementById('coachPlannerFrom');
  input.focus(); const beforeInput = state();
  for (const name of ['c', 'v', 'z', 'y', 'Delete', 'Escape']) assert.equal(key(name, input, { ctrlKey: ['c', 'v', 'z', 'y'].includes(name) }).defaultPrevented, false);
  assert.equal(state(), beforeInput); assert.equal(tool().value, 'Zoom', 'Text Escape cannot change calendar tools');
  key('Escape'); assert.equal(tool().value, ''); assert.equal(button('').getAttribute('aria-pressed'), 'true');
  const openBlock = () => [...calendar.querySelectorAll('.calendar-open-block')].find(node => node.getAttribute('aria-label').includes('09:07'));
  openBlock().click();
  openBlock().dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
  assert.equal(d.getElementById('coachWorkTimeDialog').open, false, 'Calendar command entry is menu/keyboard, not a double-click side path');
  key('Enter');
  assert.equal(d.getElementById('coachWorkTimeDialog').open, true);
  assert.equal(d.getElementById('coachWorkTimeStart').value, '09:07');
  d.getElementById('cancelCoachWorkTime').click();
  assert.equal(state(), pristine, 'Cancelling keyboard edit preserves the draft');
  key('c', calendar, { ctrlKey: true });
  assert.equal(api.getOpenClipboard().ranges[0].note, '保留备注');
  assert.equal(api.readAvailabilityHistory().canRedo, true, 'Selection/copy preserve redo');
  cell(2, 900).click();
  assert.equal(api.getOpenPasteTarget().minutes, 900);
  assert(d.querySelector('.calendar-paste-target'));
  key('v', calendar, { metaKey: true });
  const pasted = api.readScheduleState().slots.find(row => row.date === '2035-01-03' && row.start === '15:00' && row.note === '保留备注');
  assert(pasted); assert.equal(pasted.end, '16:06'); assert.equal(pasted.location, 'Zoom');
  assert.equal(api.readAvailabilityHistory().canRedo, false, 'Actual edit clears redo');
  const afterPaste = state();
  key('v', calendar, { ctrlKey: true }); assert.equal(state(), afterPaste, 'Conflicting paste is all-or-nothing');
  assert.match(d.getElementById('coachOpenOperationMessage').textContent, /重叠|冲突/);
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine, 'One undo reverses the complete paste');
  openBlock().click();
  const menu = context(openBlock());
  assert.equal(menu.hidden, false); assert.equal(menuAction('copy').disabled, false);
  assert(!menu.textContent.includes('覆盖目标'));
  key('End', d.activeElement); assert.equal(d.activeElement, menuAction('redo'));
  key('Escape', d.activeElement); assert.equal(menu.hidden, true); assert.equal(d.activeElement, calendar);
  key('F10', calendar, { shiftKey: true }); assert.equal(menu.hidden, false);
  menuAction('delete').click();
  const dialog = d.getElementById('coachCalendarDeleteDialog');
  assert.equal(dialog.open, true); assert.match(d.getElementById('coachCalendarDeleteSelection').textContent, /09:07–10:13/);
  const beforeCancel = state(); d.getElementById('cancelCoachCalendarDelete').click(); assert.equal(state(), beforeCancel);
  key('Delete'); assert.equal(dialog.open, true, 'Delete opens the same confirmation');
  d.getElementById('coachCalendarDeleteForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(dialog.open, false);
  assert(api.readScheduleState().scheduling.dateOverrides.some(row => row.kind === 'availability-closure' && row.recurrence === 'once' && row.date === date && row.start === '09:07' && row.end === '10:13'));
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine);
  openBlock().click(); context(openBlock()); menuAction('delete').click();
  d.querySelector('[name="calendarDeleteMode"][value="weekly-from"]').click();
  d.getElementById('coachCalendarDeleteForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert(api.readScheduleState().scheduling.dateOverrides.some(row => row.kind === 'availability-closure' && row.recurrence === 'weekly-from' && row.date === date && row.start === '09:07' && row.end === '10:13'));
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine);
  d.querySelector('[data-method="dropdownPanel"]').click();
  assert.equal(d.querySelectorAll('.availability-day-add').length, 7);
  assert.match(d.getElementById('dropdownOpenSlots').textContent, /09:07/);
  const viewState = state(); key('v', calendar, { ctrlKey: true }); assert.equal(state(), viewState, 'Hidden calendar cannot paste');
  d.querySelector('[data-method="calendarPanel"]').click();
  button('Zoom').click();
  gesture(cell(0, 660), cell(0, 690));
  assert.equal(JSON.stringify(api.readScheduleState().slots.find(row => row.id === booking.id)), protectedBooking, 'Drawing through a booking preserves its entire fact');
  const minute = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  assert.equal(api.readScheduleState().slots.some(row => !row.booked && row.date === date && minute(row.start) < minute(booking.end) && minute(row.end) > minute(booking.start)), false, 'Paint never manufactures open supply over a confirmed booking');
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine);
  // Actual repeated paint commits are separate gestures; the tool is not a one-shot action.
  button('Any served rink').click();
  cell(3, 960).click();
  const firstAny = state();
  assert(api.readScheduleState().slots.some(row => row.date === '2035-01-04' && row.start === '16:00' && row.location === 'Any served rink'));
  cell(4, 960).click();
  assert.equal(tool().value, 'Any served rink');
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), firstAny);
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine);
  button('').click();
  for (const tag of ['textarea', 'div']) {
    const text = d.createElement(tag);
    if (tag === 'div') text.contentEditable = 'true';
    text.setAttribute('contenteditable', tag === 'div' ? 'true' : 'false');
    d.body.append(text);
    for (const command of ['c', 'v', 'z', 'y', 'Delete', 'Escape']) {
      assert.equal(key(command, text, { ctrlKey: ['c', 'v', 'z', 'y'].includes(command) }).defaultPrevented, false);
    }
    text.remove();
  }
  assert.equal(state(), pristine);
  cell(2, 900).click();
  context(cell(2, 900));
  assert.equal(menuAction('paste').disabled, false);
  menuAction('paste').click();
  assert(api.readScheduleState().slots.some(row => row.date === '2035-01-03' && row.start === '15:00' && row.note === '保留备注'));
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine);
  cell(2, 900).click(); context(cell(2, 900));
  const retiredPaste = menuAction('paste');
  const owner = api.initializeCoachApp();
  assert.strictEqual(api.initializeCoachApp(), owner);
  owner.destroy(); owner.destroy();
  retiredPaste.click(); assert.equal(state(), pristine, 'A retired menu cannot edit the draft');
  const secondOwner = api.initializeCoachApp();
  assert.notStrictEqual(secondOwner, owner);
  assert.equal(d.getElementById('calendarWeekStart').value, date);
  key('z', calendar, { ctrlKey: true, shiftKey: true });
  assert.notEqual(state(), pristine, 'Reinitialized app still handles redo');
  key('z', calendar, { ctrlKey: true }); assert.equal(state(), pristine, 'Reinit has exactly one undo callback');
  assert.equal(JSON.stringify(api.readScheduleState().slots.find(row => row.id === booking.id)), protectedBooking);
  assert.equal(published(), initialPublished);
  assert.deepEqual(errors, []);
  console.log('Calendar UI PASS: data-free multi-day selection, continuous draw/Any/Escape, exact clipboard/target/atomic conflict, shared Delete dialog and modes, single-step undo/redo, text/context isolation, shared views, booking/publication protection.');
} finally { dom.window.close(); }
