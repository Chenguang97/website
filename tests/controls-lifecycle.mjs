import assert from 'node:assert/strict';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM } from 'jsdom';
const bundle = (await build({ stdin: { contents: `
  export { createDatePicker } from './js/ui/date-picker.js';
  export { createNonModalLayer } from './js/ui/non-modal-layer.js';
  export { initializeTimePickers } from './js/ui/time-picker.js';
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'testControls' })).outputFiles[0].text;
const template = `<template id="template"><button data-date-action="previous-month">前月</button><button type="button" data-date-month aria-label="月份"></button><button type="button" data-date-year aria-label="年份"></button><button data-date-action="next-month">后月</button><div data-date-grid></div></template>`;
const dom = new JSDOM(`${template}<section id="outer"><button id="range">范围</button><div id="range-panel" hidden><button id="date">日期</button><div id="calendar" hidden><i data-original>original</i></div></div></section><button id="outside">其他</button><label>时间<input id="time" type="time" value="09:07" data-unknown="keep" aria-controls="external" aria-haspopup="listbox"></label>`, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://controls.test/' });
try {
  const w = dom.window, d = w.document;
  const media = new w.EventTarget(); media.matches = true; w.matchMedia = () => media;
  w.HTMLElement.prototype.showPopover = function () {};
  w.HTMLElement.prototype.hidePopover = function () {};
  const observers = new Set(), NativeObserver = w.MutationObserver;
  w.MutationObserver = class extends NativeObserver {
    observe(...args) { observers.add(this); return super.observe(...args); }
    disconnect() { observers.delete(this); super.disconnect(); }
  };
  // Count actual owned document/window/media resources, not private controller state.
  // Prime jsdom's own focus-visible selector tracker before counting resources.
  d.querySelector(':focus-visible');
  const registrations = new Map();
  const add = w.EventTarget.prototype.addEventListener, remove = w.EventTarget.prototype.removeEventListener;
  const types = new Set(['click', 'keydown', 'focusin', 'scroll', 'close', 'cancel', 'resize', 'change']);
  const tracked = target => [d, w, media].includes(target);
  w.EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (tracked(this) && types.has(type)) {
      const rows = registrations.get(this) || [];
      rows.push({ type, listener, capture: Boolean(typeof options === 'boolean' ? options : options?.capture) }); registrations.set(this, rows);
    }
    return add.call(this, type, listener, options);
  };
  w.EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const rows = registrations.get(this) || [], capture = Boolean(typeof options === 'boolean' ? options : options?.capture);
    const index = rows.findIndex(row => row.type === type && row.listener === listener && row.capture === capture);
    if (index >= 0) rows.splice(index, 1);
    return remove.call(this, type, listener, options);
  };
  const count = (target, type) => (registrations.get(target) || []).filter(row => !type || row.type === type).length;
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  w.eval(bundle);
  const api = w.testControls, trigger = d.getElementById('date'), popup = d.getElementById('calendar');
  let selected = '2035-01-14', calls = 0;
  const options = { trigger, popover: popup, template: d.getElementById('template'), idPrefix: 'lifecycle', getValue: () => selected, getMin: () => '2035-01-01', getMax: () => '2035-01-31', onSelect: value => { selected = value; calls++; } };
  const old = api.createDatePicker(options);
  const picker = api.createDatePicker(options);
  old.open(); assert.equal(popup.hidden, true, 'replaced controller cannot resurrect');
  const siblings = [];
  for (let index = 0; index < 12; index++) {
    const button = d.createElement('button'), panel = d.createElement('div'); d.body.append(button, panel);
    siblings.push(api.createDatePicker({ ...options, trigger: button, popover: panel, idPrefix: `sibling-${index}` }));
  }
  assert.equal(count(d, 'click'), 1, 'many date instances share a single capture listener');
  assert.equal(count(d, 'keydown'), 1); assert.equal(count(w, 'resize'), 1);
  trigger.click(); assert.equal(popup.hidden, false); assert.equal(popup.querySelectorAll('[data-date]').length, 42);
  const active = popup.querySelector('[data-date="2035-01-14"]');
  active.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(d.activeElement.dataset.date, '2035-01-15');
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(selected, '2035-01-15'); assert.equal(calls, 1); assert.equal(popup.hidden, true); assert.equal(d.activeElement, trigger);
  picker.open();
  assert.equal(popup.querySelector('[data-date-action="next-month"]').disabled, true);
  assert.equal(popup.querySelector('[data-date-action="previous-month"]').disabled, true);
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true }));
  assert.equal(d.activeElement.dataset.date, '2035-01-31', 'month paging clamps to caller max');
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(d.activeElement.dataset.date, '2035-01-31', 'arrow navigation cannot exceed caller max');
  siblings[0].open(); assert.equal(picker.isOpen, false, 'date group has one explicit active owner'); siblings[0].close();
  const outer = d.getElementById('range-panel'), rangeTrigger = d.getElementById('range');
  const range = api.createNonModalLayer({ element: outer, anchors: [d.getElementById('outer')], restoreFocusTo: rangeTrigger, restoreOnOutside: true, onOpen() { outer.hidden = false; }, onClose() { outer.hidden = true; } });
  range.open(); picker.open();
  const escape = () => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  escape(); assert.equal(picker.isOpen, false); assert.equal(range.isOpen, true);
  escape(); assert.equal(range.isOpen, false); assert.equal(d.activeElement, rangeTrigger);
  range.open(); picker.open(); range.close(); assert.equal(picker.isOpen, false, 'parent close clears nested session');
  range.open(); picker.open(); d.getElementById('outside').focus();
  assert.equal(range.isOpen, false); assert.equal(picker.isOpen, false); assert.equal(d.activeElement.id, 'outside');
  const portal = d.createElement('div'), portalInput = d.createElement('input'); portal.append(portalInput); d.body.append(portal);
  const child = api.createNonModalLayer({ element: portal, anchors: [trigger], onOpen() { portal.hidden = false; }, onClose() { portal.hidden = true; } });
  range.open(); child.open(); portalInput.focus();
  assert.equal(range.isOpen, true, 'a portaled child focus belongs to the parent branch');
  range.destroy(); assert.equal(child.isOpen, false, 'parent destruction closes portaled children'); child.destroy();
  picker.destroy(); picker.destroy(); range.destroy(); siblings.forEach(item => item.destroy());
  assert.ok(popup.querySelector('[data-original]'), 'destroy restores caller-owned original DOM');
  assert.equal(count(d), 0); assert.equal(count(w), 0);
  const fresh = api.createDatePicker(options); fresh.open(); assert.equal(fresh.isOpen, true); fresh.destroy();

  const deferred = api.createDatePicker({ ...options, confirmSelection: true, fitViewport: true });
  deferred.open();
  const callsBefore = calls, applied = selected;
  popup.querySelector('[data-date="2035-01-20"]').click();
  assert.equal(selected, applied); assert.equal(calls, callsBefore); assert.equal(deferred.isOpen, true);
  popup.querySelector('[data-date-action="cancel"]').click();
  deferred.open(); assert.equal(popup.querySelector('[data-date][aria-selected="true"]').dataset.date, applied);
  assert.equal(popup.querySelector('[data-date-action="previous-month"]').disabled, true);
  assert.equal(popup.querySelector('[data-date-action="next-month"]').disabled, true);
  popup.querySelector('[data-date="2035-01-22"]').click();
  popup.querySelector('[data-date-action="confirm"]').click();
  assert.equal(selected, '2035-01-22'); assert.equal(calls, callsBefore + 1);
  assert.equal(d.activeElement, trigger);
  deferred.open();
  assert.equal(popup.style.overflowY, 'auto');
  deferred.destroy(); deferred.open();
  for (const name of ['left', 'top', 'maxWidth', 'maxHeight', 'overflowY', 'boxSizing']) assert.equal(popup.style[name], '', `destroy restores ${name}`);
  assert.equal(count(d), 0); assert.equal(count(w), 0);
  assert(popup.querySelector('[data-original]')); assert.equal(popup.querySelector('[data-date-action="confirm"]'), null);

  const foreignDOM = new JSDOM(`${template}<button id="foreign-trigger">日期</button><div id="foreign-panel" hidden></div>`, { pretendToBeVisual: true });
  const foreignDoc = foreignDOM.window.document;
  const local = api.createDatePicker(options);
  const foreign = api.createDatePicker({ ...options, trigger: foreignDoc.getElementById('foreign-trigger'), popover: foreignDoc.getElementById('foreign-panel'), template: foreignDoc.getElementById('template'), idPrefix: 'foreign' });
  local.open(); foreign.open();
  assert.equal(local.isOpen, true, 'a second document does not replace the first document active layer');
  foreign.destroy(); assert.equal(local.isOpen, true); local.destroy(); foreignDOM.window.close();

  const input = d.getElementById('time');
  const time = api.initializeTimePickers(d);
  assert.equal(api.initializeTimePickers(d), time);
  assert.equal(observers.size, 1); assert.equal(count(media, 'change'), 1);
  input.click(); assert.equal(d.querySelectorAll('.time-picker-popover').length, 1);
  time.destroy(); time.destroy(); await flush();
  assert.equal(d.querySelector('.time-control'), null); assert.equal(d.querySelector('.time-picker-popover'), null);
  assert.equal(input.value, '09:07'); assert.equal(input.dataset.unknown, 'keep');
  assert.equal(input.getAttribute('aria-controls'), 'external'); assert.equal(input.getAttribute('aria-haspopup'), 'listbox'); assert.equal(input.hasAttribute('aria-expanded'), false);
  assert.equal(observers.size, 0); assert.equal(count(d), 0); assert.equal(count(w), 0); assert.equal(count(media), 0);
  input.click(); assert.equal(d.querySelector('.time-picker-popover'), null, 'destroyed listeners cannot reopen');
  const second = api.initializeTimePickers(d); assert.notEqual(second, time); time.destroy();
  const dynamic = d.createElement('input'); dynamic.type = 'time'; dynamic.value = '23:59'; d.body.append(dynamic); await flush();
  assert.equal(d.querySelectorAll('.time-control').length, 2);
  second.open(dynamic, { focusPicker: true }); assert.equal(d.querySelectorAll('.time-picker-popover').length, 1);
  dynamic.parentElement.remove(); await flush();
  assert.equal(d.querySelector('.time-picker-popover'), null); assert.equal(dynamic.parentNode, null, 'detached controls are released from owned wrappers');
  d.body.append(dynamic); await flush();
  const destination = d.createElement('section'); d.body.append(destination); destination.append(dynamic); await flush();
  assert.equal(dynamic.parentElement.parentElement, destination, 'moving an input rebinds at its actual owner');
  assert.equal(d.querySelectorAll('.time-control').length, 2);
  dynamic.type = 'text'; dynamic.value = '24:00'; await flush();
  second.open(dynamic); assert.equal(d.querySelector('.time-picker-popover'), null);
  const pending = d.createElement('input'); pending.type = 'time'; d.body.append(pending);
  second.destroy(); await flush();
  assert.equal(d.querySelector('.time-control'), null); assert.equal(dynamic.value, '24:00');
  assert.equal(observers.size, 0); assert.equal(count(d), 0); assert.equal(count(w), 0); assert.equal(count(media), 0);
  const third = api.initializeTimePickers(d); assert.notEqual(third, second);
  const modal = d.createElement('dialog'); d.body.append(modal); modal.append(input);
  await flush(); third.open(input);
  assert.equal(d.querySelector('.time-picker-popover').parentElement, modal, 'popover belongs to the native modal host');
  const unrelated = d.createElement('dialog'); d.body.append(unrelated);
  unrelated.dispatchEvent(new w.Event('close'));
  assert.equal(d.querySelector('.time-picker-popover'), null, 'preserve existing document-level native-dialog dismissal; see CORRECTNESS.md');
  third.open(input);
  modal.dispatchEvent(new w.Event('close'));
  assert.equal(d.querySelector('.time-picker-popover'), null, 'closing the native modal releases the time panel session');
  third.destroy();
  assert.equal(count(d), 0); assert.equal(count(w), 0);
  console.log('Controls lifecycle PASS: one document layer owner, replacement/reinit, calendar keyboard/bounds, nested Escape/parent close/external focus, destroy restores DOM/ARIA, dynamic move/remove/reinsert, 24:00, pending observers and all document/window/media resources released.');
} finally { dom.window.close(); }
