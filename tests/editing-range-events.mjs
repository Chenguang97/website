import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

const script = (await build({
  stdin: { contents: `
    import { ready as productEntryReady } from './js/coach-entry.js'; window.productEntryReady = productEntryReady;
    import { fixture } from './js/core/state.js';
    import { ensureEditingRange } from './js/coach/availability/editing-range.js';
    import { initializePlannerDatePickers } from './js/coach/availability/planner-date-picker.js';
    import { initializeAvailabilityWeekPicker } from './js/coach/availability/week-navigation.js';
    import { initializeCoachScheduleDatePicker, openCoachScheduleDatePicker, closeCoachScheduleDatePicker } from './js/coach/bookings/date-picker.js';
    window.testRangeEvents = { fixture, ensureEditingRange, initializePlannerDatePickers, initializeAvailabilityWeekPicker, initializeCoachScheduleDatePicker, openCoachScheduleDatePicker, closeCoachScheduleDatePicker };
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
  const snapshot = () => { const state = w.testRangeEvents.fixture.inspect(); return JSON.stringify({ bookings: state.slots.filter(slot => slot.booked), published: state.publishedSlots, publishedPlanning: state.publishedScheduling, requests: state.bookingRequests, storage: w.localStorage }); };
  const before = snapshot();
  const fields = d.getElementById('coachEditingRangeFields');
  const from = d.getElementById('coachPlannerFrom'), to = d.getElementById('coachPlannerTo');
  assert.equal(fields.closest('[hidden], .is-hidden'), null);
  assert.equal(d.querySelector('#coachEditingRangeTrigger, #coachEditingRangeSummary, #closeCoachEditingRange'), null);
  const end = to.value;
  field('coachPlannerTo', '2000-01-01');
  assert.equal(to.getAttribute('aria-invalid'), 'true');
  await click(d.querySelector('[data-method="dropdownPanel"]'));
  const plus = d.querySelector('#dropdownOpenSlots .availability-day-add');
  plus.focus(); await click(plus);
  assert.equal(d.activeElement, to, 'Correction focus survives native-style microtask/document event ordering');
  assert.equal(d.getElementById('coachWorkTimeDialog').open, false);
  assert.equal(fields.closest('[hidden]'), null);
  const outside = d.createElement('input'); d.body.append(outside);
  outside.focus(); await click(outside);
  assert.equal(d.activeElement, outside, 'Independent input focus is never stolen');
  assert.equal(fields.closest('[hidden]'), null, 'Outside interaction cannot hide inline fields');
  plus.focus(); await click(plus); assert.equal(d.activeElement, to);
  field('coachPlannerTo', end);
  const escape = () => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  for (const suffix of ['From', 'To']) {
    const input = d.getElementById(`coachPlanner${suffix}`);
    const trigger = d.getElementById(`coachPlanner${suffix}Trigger`);
    const popup = d.getElementById(`coachPlanner${suffix}Popover`);
    await click(trigger); assert.equal(popup.hidden, false);
    const selected = popup.querySelector('[data-date][tabindex="0"]').dataset.date;
    let inputs = 0, changes = 0;
    const onInput = () => inputs++, onChange = () => changes++;
    input.addEventListener('input', onInput); input.addEventListener('change', onChange);
    await click(popup.querySelector(`[data-date="${selected}"]`));
    assert.equal(popup.hidden, true, 'Range date picker retains immediate selection');
    assert.equal(input.value, selected); assert.equal(inputs, 1); assert.equal(changes, 1);
    input.removeEventListener('input', onInput); input.removeEventListener('change', onChange);
    await click(trigger); escape();
    assert.equal(popup.hidden, true); assert.equal(d.activeElement, trigger);
    escape(); assert.equal(fields.closest('[hidden]'), null, 'No obsolete outer layer consumes another Escape');
    await click(trigger); outside.focus();
    assert.equal(popup.hidden, true); assert.equal(d.activeElement, outside);
    await click(trigger); await click(d.body); assert.equal(popup.hidden, true);
  }
  const api = w.testRangeEvents;
  const dateOwner = api.initializePlannerDatePickers();
  assert.equal(api.initializePlannerDatePickers(), dateOwner);
  dateOwner.open('From'); dateOwner.destroy(); dateOwner.destroy();
  assert.equal(d.getElementById('coachPlannerFromPopover').hidden, true);
  await click(from); dateOwner.open('From');
  assert.equal(d.getElementById('coachPlannerFromPopover').hidden, true, 'Destroyed owner cannot reopen or retain input listeners');
  const nextDates = api.initializePlannerDatePickers();
  assert.notEqual(nextDates, dateOwner);
  dateOwner.destroy();
  await click(from); assert.equal(d.getElementById('coachPlannerFromPopover').hidden, false);
  escape(); nextDates.destroy();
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
  assert.equal(snapshot(), before, 'Scope inputs may create owned drafts; correction/dismissal preserve bookings, publication and storage');
  assert.deepEqual(errors, []);
  console.log('Inline range PASS: invalid-day correction survives native-style event ordering; fields always visible; immediate date selection once, Escape/outside/focus cleanup; single owner destroy/rebuild; no booked/published/storage writes.');
} finally { dom.window.close(); }
