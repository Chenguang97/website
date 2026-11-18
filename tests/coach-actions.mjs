import { installStaticServiceTransport } from "./fixtures/static-service.mjs";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';

const script = (await build({
  stdin: { contents: `
    import { ready as productEntryReady } from './js/coach-entry.js'; window.productEntryReady = productEntryReady;
    import { fixture, readScheduleState, readAvailabilityChanges, publishAvailabilityDraft } from './js/core/state.js';
    import { cancelBooking } from './js/core/bookings.js';
    import { saveAvailabilityChanges } from './js/coach/availability/actions.js';
    import { undoAvailabilityChange } from './js/coach/availability/undo.js';
    import { undoCoachBookingChange } from './js/coach/bookings/undo.js';
    import { renderCoachPage } from './js/coach/render.js';
    import { addDaysIso, todayIso, startOfWeekIso } from './js/core/utils-data.js';
    window.actionTest = { fixture, publishAvailabilityDraft, readScheduleState, readAvailabilityChanges, cancelBooking, saveAvailabilityChanges, undoAvailabilityChange, undoCoachBookingChange, renderCoachPage, addDaysIso, todayIso, startOfWeekIso };
  `, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser', format: 'iife',
})).outputFiles[0].text;
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://website.test/coach/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
  beforeParse(w) {
    w.confirm = () => true;
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  },
});
try {
  const w = dom.window, d = w.document;
  installStaticServiceTransport(w);
  w.eval(script); await w.productEntryReady;
  const api = w.actionTest;
  const date = api.addDaysIso(api.todayIso(), 21);
  const booking = { id: 'controller-protected-booking', coachId: 'maya', date, start: '11:07', end: '11:39', location: 'Zoom', booked: true, status: 'Booked', lessonPrice: 87, customFixture: { unknown: 'retained' } };
  api.fixture.installDraftSlots([booking]); api.fixture.installRequests([]); assert.equal(api.publishAvailabilityDraft().ok, true);
  const field = (id, value) => { const n = d.getElementById(id); n.value = value; n.dispatchEvent(new w.Event('change', { bubbles: true })); };
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  field('calendarWeekStart', api.startOfWeekIso(date));
  field('coachPlannerFrom', date); field('coachPlannerTo', date); field('coachPlannerScope', 'dates');
  api.renderCoachPage(); d.querySelector('[data-method="dropdownPanel"]').click();
  const add = () => d.querySelector(`#dropdownOpenSlots [data-work-day="${date}"] .availability-day-add`).click();
  const submit = () => d.getElementById('coachWorkTimeForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  add(); field('coachWorkTimeStart', '14:07'); field('coachWorkTimeEnd', '15:13'); field('coachWorkTimeLocation', 'Zoom'); submit();
  assert.equal(api.readAvailabilityChanges().dirty, true);
  const draft = JSON.stringify(api.readScheduleState().slots);
  const published = JSON.stringify(api.readScheduleState().publishedSlots);
  const nativeSet = w.Storage.prototype.setItem;
  w.Storage.prototype.setItem = () => { throw new Error('fixture persistence unavailable'); };
  api.saveAvailabilityChanges();
  assert.equal(JSON.stringify(api.readScheduleState().slots), draft, 'Failed save retains the editing draft');
  assert.equal(JSON.stringify(api.readScheduleState().publishedSlots), published, 'Failed save does not publish');
  assert.equal(api.readAvailabilityChanges().dirty, true);
  assert.equal(d.getElementById('coachSaveError').hidden, false, 'Typed failure reaches existing save feedback owner');
  api.undoAvailabilityChange();
  assert.equal(JSON.stringify(api.readScheduleState().publishedSlots), published);
  assert.equal(api.readScheduleState().slots.some(slot => slot.start === '14:07'), false, 'Failure leaves availability undo available');
  assert.equal(JSON.stringify(api.readScheduleState().slots.find(slot => slot.id === booking.id)), JSON.stringify(booking));
  w.Storage.prototype.setItem = nativeSet;
  const cancelled = api.cancelBooking(booking.id, { role: 'coach', name: 'Maya Chen' });
  assert.equal(cancelled.ok, true);
  const cancelledState = JSON.stringify(api.readScheduleState().publishedSlots);
  w.Storage.prototype.setItem = () => { throw new Error('fixture persistence unavailable'); };
  api.undoCoachBookingChange();
  assert.equal(JSON.stringify(api.readScheduleState().publishedSlots), cancelledState, 'Failed booking undo keeps the current booking facts');
  w.Storage.prototype.setItem = nativeSet;
  api.undoCoachBookingChange();
  const restored = api.readScheduleState().publishedSlots.find(slot => slot.id === booking.id);
  assert.equal(restored.booked, true, 'Successful retry consumes retained undo only after persistence');
  assert.equal(restored.lessonPrice, booking.lessonPrice);
  assert.equal(restored.date, date);
  assert.equal(restored.start, booking.start);
  assert.equal(restored.customFixture.unknown, 'retained');
  assert.deepEqual(errors, []);
  process.stdout.write('Coach actions PASS: named availability commands, exact-minute dialog, typed save failure/draft/publication protection, availability undo retained, failed booking undo retry and unchanged booking time/price/unknown fields.\n');
} finally { dom.window.close(); }
