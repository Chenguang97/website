import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

// R-002: the calendar context menu's Undo/Redo only reflect open-slot edits.
// R-001: arrangement-mode switching and its tooltip stay consistent.
process.env.TZ = 'America/Los_Angeles';
const source = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/coach-entry.js';
    export { fixture, readScheduleState, readAvailabilityHistory, readCoachAvailabilityScope, recordCoachProfileUndo, captureCoachProfileUndo } from './js/core/state.js';
    export { renderCoachPage } from './js/coach/render.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'undoHistoryTest',
})).outputFiles[0].text;

function mount(storage = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
    url: 'https://undo-history.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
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
      for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
    },
  });
  return { dom, errors };
}

async function open(storage) {
  const { dom, errors } = mount(storage);
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w); w.eval(source); await w.undoHistoryTest.ready;
  const api = w.undoHistoryTest;
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  api.renderCoachPage();
  const calendar = d.getElementById('dragCalendar');
  let hit = null;
  d.elementsFromPoint = () => hit ? [hit] : [];
  const cell = (day, minutes) => calendar.querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`)
    || calendar.querySelectorAll('.calendar-cell')[day * 2];
  const context = node => {
    hit = node;
    node.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    hit = null;
    return d.getElementById('coachOpenContextMenu');
  };
  const closeMenu = () => d.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true }));
  const item = action => d.querySelector(`#coachOpenContextMenu [data-calendar-action="${action}"]`);
  const shortcut = (key, shiftKey = false) => {
    const event = new w.KeyboardEvent('keydown', { key, metaKey: true, shiftKey, bubbles: true, cancelable: true });
    calendar.dispatchEvent(event); return event;
  };
  const state = () => JSON.stringify({ slots: api.readScheduleState().slots, scheduling: api.readScheduleState().scheduling });
  return { dom, w, d, api, errors, calendar, cell, context, closeMenu, item, shortcut, state };
}

let page = await open();
try {
  const { w, d, api, errors, calendar, cell, context, closeMenu, item, shortcut, state } = page;
  const feedback = d.getElementById('coachOpenOperationMessage');
  // 1) Fresh page, nothing edited: both disabled like Delete, with reasons, shortcuts inert.
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: false, canRedo: false });
  // Coach-profile history shares the owner stack but never enables calendar Undo.
  api.recordCoachProfileUndo(api.captureCoachProfileUndo('maya'));
  assert.equal(api.readAvailabilityHistory().canUndo, false, 'Profile history is not calendar history');
  const target = cell(1, 600);
  assert(target, 'calendar cell rendered');
  context(target);
  for (const action of ['undo', 'redo']) {
    assert.equal(item(action).getAttribute('aria-disabled'), 'true', `${action} is disabled without edits (same aria-disabled styling as Delete)`);
  }
  const before = state();
  item('undo').click();
  const tip = d.getElementById('coachCalendarActionTooltip');
  assert.equal(tip.hidden, false); assert.match(tip.textContent, /没有可撤销/);
  item('redo').dispatchEvent(new w.MouseEvent('mouseenter'));
  assert.match(tip.textContent, /没有可重做/);
  assert.equal(state(), before);
  // 5) While the menu is open no calendar title can surface over it; titles return afterwards.
  assert.equal(calendar.querySelectorAll('[title]').length, 0, 'Cell titles are parked while the menu is open');
  closeMenu();
  assert.equal(d.getElementById('coachOpenContextMenu').hidden, true);
  assert(calendar.querySelectorAll('.calendar-cell[title]').length > 0, 'Cell titles are restored after closing');
  assert.equal(calendar.querySelectorAll('[data-menu-title]').length, 0);
  calendar.tabIndex = 0; calendar.focus();
  for (const shift of [false, true]) {
    shortcut('z', shift);
    assert.equal(state(), before);
    assert.equal(feedback.hidden, true, 'Empty ⌘Z/⇧⌘Z shows no error');
  }

  // 2) Navigation, optimization range and arrangement switches are not undo steps.
  d.getElementById('nextCalendarWeek').click();
  d.getElementById('prevCalendarWeek')?.click();
  for (const input of d.querySelectorAll('[data-optimize-scope]')) { input.checked = true; input.dispatchEvent(new w.Event('change', { bubbles: true })); }
  for (let i = 0; i < 3; i++) {
    d.getElementById('coachArrangementFree').click();
    assert.equal(api.readCoachAvailabilityScope('maya').mode, 'dates');
    d.getElementById('coachArrangementWeekly').click();
    assert.equal(api.readCoachAvailabilityScope('maya').mode, 'weekly');
  }
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: false, canRedo: false }, 'Browsing and mode switching leave Undo/Redo unavailable');
  d.getElementById('coachArrangementFree').click();
  context(cell(1, 600));
  assert.equal(item('undo').getAttribute('aria-disabled'), 'true');
  assert.equal(item('redo').getAttribute('aria-disabled'), 'true');
  closeMenu();

  // 4) A real open-slot edit enables Undo; Undo enables Redo; mode switches in between keep the mode.
  d.getElementById('calendarWeekStart').value = '2035-01-07';
  api.renderCoachPage();
  const draw = (day) => {
    const node = cell(day, 600);
    d.getElementById('calendarLocationType').value = 'Zoom';
    calendar.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    node.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    d.getElementById('calendarLocationType').value = '';
  };
  const free = state();
  draw(1);
  const once = state();
  assert.notEqual(once, free, 'Drawing changes the draft');
  draw(2);
  const twice = state();
  assert.notEqual(twice, once);
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: true, canRedo: false });
  context(cell(3, 600));
  assert.equal(item('undo').getAttribute('aria-disabled'), 'false');
  assert.equal(item('redo').getAttribute('aria-disabled'), 'true');
  closeMenu();
  d.getElementById('coachArrangementWeekly').click();
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: true, canRedo: false }, 'A switch neither adds nor clears history');
  calendar.focus();
  shortcut('z');
  assert.equal(api.readCoachAvailabilityScope('maya').mode, 'weekly', 'Undo never reverts the arrangement mode');
  assert.equal(d.getElementById('coachArrangementWeekly').checked, true);
  const unordered = json => { const value = JSON.parse(json); return { slots: value.slots.map(row => JSON.stringify(row)).sort(), templates: value.scheduling.templates }; };
  assert.deepEqual(unordered(state()).slots, unordered(once).slots, 'One undo removes the second drawing');
  d.getElementById('coachArrangementFree').click();
  shortcut('z');
  assert.deepEqual(unordered(state()).slots, unordered(free).slots, 'Second undo restores the original draft');
  assert.equal(api.readCoachAvailabilityScope('maya').mode, 'dates');
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: false, canRedo: true });
  context(cell(3, 600));
  assert.equal(item('undo').getAttribute('aria-disabled'), 'true');
  assert.equal(item('redo').getAttribute('aria-disabled'), 'false');
  item('redo').click();
  assert.deepEqual(unordered(state()).slots, unordered(once).slots);
  shortcut('z', true);
  assert.deepEqual(unordered(state()).slots, unordered(twice).slots, 'Redo replays both steps in order');
  assert.equal(api.readCoachAvailabilityScope('maya').mode, 'dates');
  assert.deepEqual({ ...api.readAvailabilityHistory() }, { canUndo: true, canRedo: false });
  assert.deepEqual(errors, []);

  // 3) Reload: history is in-memory only, so a refreshed page starts with nothing to undo.
  d.getElementById('saveProfileChanges').click();
  const saved = { ...w.localStorage };
  page.dom.window.close();
  page = await open(saved);
  assert.deepEqual({ ...page.api.readAvailabilityHistory() }, { canUndo: false, canRedo: false }, 'Refresh clears history');
  page.context(page.cell(1, 600));
  assert.equal(page.item('undo').getAttribute('aria-disabled'), 'true');
  assert.equal(page.item('redo').getAttribute('aria-disabled'), 'true');
  assert.deepEqual(page.errors, []);
  console.log('calendar-undo-history PASS: fresh/reloaded pages disable Undo/Redo with reasons and inert shortcuts, profile/navigation/optimization/mode switches stay out of calendar history, multi-step undo/redo keeps the current mode, titles never cover the open menu.');
} finally {
  page.dom.window.close();
}
