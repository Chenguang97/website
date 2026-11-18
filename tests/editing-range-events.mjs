import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

const script = (await build({
  stdin: { contents: `
    import { ready as productEntryReady } from './js/coach-entry.js'; window.productEntryReady = productEntryReady;
    import { fixture } from './js/core/state.js';
    import { initializeEditingRange, openEditingRange } from './js/coach/availability/editing-range.js';
    import { initializePlannerDatePickers } from './js/coach/availability/planner-date-picker.js';
    import { initializeAvailabilityWeekPicker } from './js/coach/availability/week-navigation.js';
    import { initializeCoachScheduleDatePicker, openCoachScheduleDatePicker, closeCoachScheduleDatePicker } from './js/coach/bookings/date-picker.js';
    window.testRangeEvents = { fixture, initializeEditingRange, openEditingRange, initializePlannerDatePickers, initializeAvailabilityWeekPicker, initializeCoachScheduleDatePicker, openCoachScheduleDatePicker, closeCoachScheduleDatePicker };
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', platform: 'browser',
})).outputFiles[0].text;
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://website.test/coach/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
  beforeParse(window) {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    window.HTMLElement.prototype.scrollIntoView = () => {};
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
    // Native pointer dispatch may checkpoint microtasks between the target's
    // listener and document bubbling. jsdom .click() normally runs both inside
    // one JS stack. Defer document bubble callbacks to reproduce that ordering;
    // capture callbacks still run before the activating target, as in a browser.
    const add = window.document.addEventListener.bind(window.document);
    window.document.addEventListener = (type, callback, options) => {
      const capture = typeof options === 'boolean' ? options : options?.capture;
      if (type === 'click' && !capture) {
        add(type, event => window.queueMicrotask(() => {
          if (typeof callback === 'function') callback.call(window.document, event);
          else callback.handleEvent(event);
        }), options);
      } else add(type, callback, options);
    };
  },
});
try {
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w);
  w.eval(script); await w.productEntryReady;
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const click = async node => { node.click(); await flush(); };
  const field = (id, value) => { const input = d.getElementById(id); input.value = value; input.dispatchEvent(new w.Event('change', { bubbles: true })); };
  await click(d.querySelector('[data-coach-panel="availabilityPanel"]'));
  const state = w.testRangeEvents.fixture.inspect();
  const snapshot = () => JSON.stringify({ slots: state.slots, planning: state.scheduling, published: state.publishedSlots, publishedPlanning: state.publishedScheduling, requests: state.bookingRequests, storage: w.localStorage });
  const before = snapshot();
  const trigger = d.getElementById('coachEditingRangeTrigger'), panel = d.getElementById('coachBaseAvailabilitySettings');
  const from = d.getElementById('coachPlannerFrom'), to = d.getElementById('coachPlannerTo');
  assert.equal(panel.firstElementChild, d.getElementById('closeCoachEditingRange'), 'Close is first in DOM and visual flow, above both date fields');
  await click(trigger);
  const end = to.value;
  field('coachPlannerTo', '2000-01-01');
  assert.equal(to.getAttribute('aria-invalid'), 'true');
  await click(d.getElementById('closeCoachEditingRange'));
  await click(d.querySelector('[data-method="dropdownPanel"]'));
  const plus = d.querySelector('#dropdownOpenSlots .availability-day-add');
  plus.focus(); await click(plus);
  assert.equal(panel.hidden, false, 'Invalid day-add must retain correction after target microtasks and document bubbling');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(d.activeElement, to, 'Correction focus stays on the invalid field');
  assert.equal(d.getElementById('coachWorkTimeDialog').open, false);
  // The next, distinct background click must still dismiss, not be swallowed.
  await click(d.body);
  assert.equal(panel.hidden, true);
  assert.equal(d.activeElement, trigger);
  plus.focus(); await click(plus);
  const outside = d.createElement('input'); d.body.append(outside);
  outside.focus(); await click(outside);
  assert.equal(panel.hidden, true, 'A subsequent real external focus/click closes the layer');
  assert.equal(d.activeElement, outside, 'External input focus is not stolen');
  plus.focus(); await click(plus);
  await click(outside);
  assert.equal(panel.hidden, true, 'Outside click also dismisses without a preceding focus event');
  plus.focus(); await click(plus);
  field('coachPlannerTo', end);
  await click(from);
  assert.equal(d.getElementById('coachPlannerFromPopover').hidden, false);
  const escape = () => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  escape(); assert.equal(panel.hidden, false, 'Nested calendar Escape still leaves outer range open');
  escape(); assert.equal(panel.hidden, true);
  for (const suffix of ['From', 'To']) {
    await click(trigger);
    assert.equal(d.activeElement, d.getElementById('coachPlannerScope'), 'Opening keeps the established initial control focus');
    await click(d.getElementById(`coachPlanner${suffix}Trigger`));
    const popup = d.getElementById(`coachPlanner${suffix}Popover`);
    assert.equal(popup.hidden, false);
    await click(d.getElementById('closeCoachEditingRange'));
    assert.equal(panel.hidden, true, 'Top close dismisses range with either nested calendar open');
    assert.equal(popup.hidden, true, 'Top close cleans up the nested calendar');
    assert.equal(d.activeElement, trigger);
  }
  const api = w.testRangeEvents;
  const rangeOwner = api.initializeEditingRange(), dateOwner = api.initializePlannerDatePickers();
  assert.equal(api.initializeEditingRange(dateOwner), rangeOwner);
  assert.equal(api.initializePlannerDatePickers(), dateOwner);
  rangeOwner.destroy(); rangeOwner.destroy();
  await click(trigger); api.openEditingRange(); assert.equal(panel.hidden, true, 'destroy removes trigger listeners and stale public opens cannot recreate owners');
  await click(from); assert.equal(d.getElementById('coachPlannerFromPopover').hidden, true, 'range destruction releases its owned date/input listeners');
  const nextDates = api.initializePlannerDatePickers(), nextRange = api.initializeEditingRange(nextDates);
  assert.notEqual(nextRange, rangeOwner); assert.notEqual(nextDates, dateOwner);
  rangeOwner.destroy(); dateOwner.destroy(); rangeOwner.setDatePickers(nextDates);
  await click(trigger); assert.equal(panel.hidden, false, 'old destroy cannot remove replacement owner');
  await click(from); assert.equal(d.getElementById('coachPlannerFromPopover').hidden, false);
  escape(); assert.equal(panel.hidden, false);
  escape(); assert.equal(panel.hidden, true);
  nextRange.destroy();
  const oldWeek = api.initializeAvailabilityWeekPicker(() => {}), newWeek = api.initializeAvailabilityWeekPicker(() => {});
  oldWeek.open(); assert.equal(d.getElementById('availabilityWeekPopover').hidden, true);
  newWeek.open(); assert.equal(d.getElementById('availabilityWeekPopover').hidden, false);
  oldWeek.destroy(); newWeek.destroy();
  const oldBooking = api.initializeCoachScheduleDatePicker(), newBooking = api.initializeCoachScheduleDatePicker();
  assert.equal(oldBooking, newBooking, 'Repeated booking picker initialization returns the same owner');
  oldBooking.destroy();
  const rebuiltBooking = api.initializeCoachScheduleDatePicker();
  api.openCoachScheduleDatePicker(); oldBooking.destroy();
  assert.equal(d.getElementById('coachScheduleDatePopover').hidden, false, 'Destroyed old handle cannot detach rebuilt booking picker');
  api.closeCoachScheduleDatePicker({ restoreFocus: false }); rebuiltBooking.destroy();
  api.openCoachScheduleDatePicker(); assert.equal(d.getElementById('coachScheduleDatePopover').hidden, true);
  assert.equal(snapshot(), before, 'Correction and dismissal never change drafts, bookings, publication or storage');
  assert.deepEqual(errors, []);
  console.log('Range event ordering PASS: microtask checkpoint before document bubbling, invalid-day correction remains focused/open, next outside click/focus closes without stealing input focus, nested Escape and no data/storage changes.');
} finally { dom.window.close(); }
