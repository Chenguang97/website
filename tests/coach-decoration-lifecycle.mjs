import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM } from 'jsdom';

const source = (await build({
  stdin: { contents: `
    export { initializeCoachWelcome } from './js/coach/welcome.js';
    export { initializeCoachSaveToolbarLayout } from './js/coach/save-toolbar-layout.js';
    export { initializeCoachBookingListLayout } from './js/coach/bookings/list-layout.js';
    export { initializeCoachTabMotion } from './js/coach/tab-motion.js';
    export { initializeBookingViewMotion } from './js/coach/bookings/view-motion.js';
    export { initializeBookingPeriodMotion } from './js/coach/bookings/period-motion.js';
    export { initializeAvailabilityMethodMotion } from './js/coach/availability/method-motion.js';
    export { readScheduleState, readAvailabilityChanges, readProfileState } from './js/core/state.js';
  `, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'decorationTest', platform: 'browser',
})).outputFiles[0].text;
const records = { listeners: [], media: [], observers: [], intervals: new Map(), frames: new Map(), cancelled: [] };
let nextInterval = 0, nextFrame = 0, time = 0, measures = 0;
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://test.local/coach/', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(w) {
    for (const target of [w, w.document]) {
      const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
      const tracked = new Set(['focus', 'visibilitychange', 'resize', 'scroll']);
      target.addEventListener = (type, callback, options) => {
        if (tracked.has(type)) records.listeners.push({ target, type, callback, options });
        add(type, callback, options);
      };
      target.removeEventListener = (type, callback, options) => {
        const index = records.listeners.findIndex(row => row.target === target && row.type === type && row.callback === callback && row.options === options);
        if (index >= 0) records.listeners.splice(index, 1);
        remove(type, callback, options);
      };
    }
    w.matchMedia = query => {
      const listeners = new Set();
      const media = { matches: query.includes('min-width'), listeners,
        addEventListener(type, callback) { listeners.add(callback); },
        removeEventListener(type, callback) { listeners.delete(callback); },
      };
      records.media.push(media);
      return media;
    };
    w.ResizeObserver = class {
      constructor(callback) { this.callback = callback; this.active = false; records.observers.push(this); }
      observe() { this.active = true; }
      disconnect() { this.active = false; }
    };
    w.setInterval = callback => { const id = nextInterval++; records.intervals.set(id, callback); return id; };
    w.clearInterval = id => records.intervals.delete(id);
    w.requestAnimationFrame = callback => { const id = nextFrame++; records.frames.set(id, callback); return id; };
    w.cancelAnimationFrame = id => { records.cancelled.push(id); records.frames.delete(id); };
    w.performance.now = () => time;
    w.HTMLElement.prototype.getBoundingClientRect = function () { measures++; return { left: 20, right: 560, top: 0, bottom: 88, width: 540, height: 88 }; };
  },
});
try {
  const w = dom.window, d = w.document;
  Object.defineProperty(d.documentElement, 'clientWidth', { value: 1440, configurable: true });
  d.getElementById('coachSaveToolbar').style.setProperty('--coach-save-side-width', '220px');
  w.eval(source);
  const api = w.decorationTest;
  const snapshot = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), profile: api.readProfileState(), storage: { ...w.localStorage } });
  const business = snapshot();
  w.getComputedStyle(d.body);
  const baselineListeners = [...records.listeners];
  function captureQueued() {
    return [...records.listeners.filter(row => !baselineListeners.includes(row)).map(row => row.callback), ...records.media.flatMap(media => [...media.listeners]),
      ...records.observers.filter(observer => observer.active).map(observer => observer.callback),
      ...records.intervals.values(), ...records.frames.values()];
  }
  function assertRetired(callbacks, invoke) {
    const before = { measures, body: d.body.innerHTML, frames: records.frames.size };
    callbacks.forEach(callback => callback(new w.Event('queued')));
    invoke?.();
    assert.equal(measures, before.measures, 'Retired callbacks cannot measure a new owner');
    assert.equal(d.body.innerHTML, before.body, 'Retired callbacks cannot redraw new controls');
    assert.equal(records.frames.size, before.frames, 'Retired callbacks cannot schedule a new frame');
  }
  const layoutInitializers = [api.initializeCoachWelcome, api.initializeCoachSaveToolbarLayout, api.initializeCoachBookingListLayout];
  for (const initialize of layoutInitializers) {
    const first = initialize(); assert.equal(initialize(), first);
    const callbacks = captureQueued(); first.destroy(); first.destroy();
    assert.equal(records.intervals.size, 0); assert.deepEqual(records.listeners, baselineListeners, 'Only pre-existing platform listeners remain');
    assert.equal(records.observers.filter(observer => observer.active).length, 0);
    const second = initialize(); assert.notEqual(second, first);
    assertRetired(callbacks, () => first.destroy());
    second.destroy();
  }
  const variants = [
    [api.initializeCoachTabMotion, '[data-coach-panel]', 'coach-tab-liquid', 'aria-selected'],
    [api.initializeBookingViewMotion, '.booking-subtab', 'booking-view-liquid', 'aria-selected'],
    [api.initializeBookingPeriodMotion, '[data-coach-booking-period]', 'booking-period-liquid', 'aria-pressed'],
    [api.initializeAvailabilityMethodMotion, '[data-method]', 'availability-method-liquid', 'aria-selected'],
  ];
  for (const [initialize, selector, className, attribute] of variants) {
    const buttons = [...d.querySelectorAll(selector)]; assert.ok(buttons.length >= 2, selector);
    const root = buttons[0].parentElement;
    root.getBoundingClientRect = () => { measures++; return { left: 20, right: 560, width: 540, height: 88 }; };
    buttons.forEach((button, index) => {
      button.setAttribute(attribute, String(index === 0));
      button.getBoundingClientRect = () => { measures++; return { left: 28+index*180, width: 164, height: 68 }; };
    });
    const foreign = d.createElementNS('http://www.w3.org/2000/svg', 'svg'); foreign.classList.add('foreign-decoration'); root.append(foreign);
    const first = initialize(buttons); assert.equal(initialize(buttons), first);
    first.animate(buttons[1]); assert.equal(records.frames.size, 1, 'A live decoration still animates');
    const frameId = [...records.frames.keys()][0];
    const callbacks = captureQueued(); first.destroy();
    assert.ok(records.cancelled.includes(frameId), 'Destroy cancels its active RAF, including id zero');
    assert.equal(records.frames.size, 0);
    assert.equal(root.querySelectorAll('.'+className).length, 0);
    assert.equal(foreign.isConnected, true);
    assert.equal(records.media.reduce((sum, media) => sum+media.listeners.size, 0), 0);
    assert.equal(records.observers.filter(observer => observer.active).length, 0);
    buttons.forEach((button, index) => button.setAttribute(attribute, String(index === 1)));
    const second = initialize(buttons); assert.notEqual(second, first);
    const resting = root.querySelector('.'+className+' path').getAttribute('d');
    second.animate(buttons[0]);
    assertRetired(callbacks, () => { first.refresh(); first.animate(buttons[0]); first.destroy(); });
    time += 10000;
    const active = [...records.frames.values()]; records.frames.clear(); active.forEach(callback => callback(time));
    assert.notEqual(root.querySelector('.'+className+' path').getAttribute('d'), resting, 'Rebuilt controller animates from current DOM selection');
    second.destroy(); foreign.remove();
  }
  assert.ok(records.cancelled.includes(0), 'The zero-id RAF was actually covered');
  assert.deepEqual(records.listeners, baselineListeners, 'Only pre-existing platform listeners remain');
  assert.equal(records.intervals.size, 0);
  assert.equal(records.frames.size, 0);
  assert.equal(records.observers.filter(observer => observer.active).length, 0);
  assert.equal(records.media.reduce((sum, media) => sum+media.listeners.size, 0), 0);
  assert.equal(snapshot(), business, 'Decoration lifecycle never mutates business drafts, profile or storage');
  process.stdout.write('Coach decoration lifecycle PASS: true resource symmetry, queued old callbacks inert after rebuild, all motion wrappers and tab RAF zero, current DOM selection, foreign decoration preserved, no business/storage writes.\n');
} finally { dom.window.close(); }
