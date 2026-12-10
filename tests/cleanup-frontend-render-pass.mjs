import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';

// Instrument the real operation boundary in the test bundle only. No production
// hooks, caches or globals are needed to count actual projection construction.
const probe = {
  name: 'render-pass-capture-count',
  setup(api) {
    api.onLoad({ filter: /[/\\]coach[/\\]bookings[/\\]read-model\.js$/ }, args => ({
      contents: `let captureCount = 0; export const readCaptureCount = () => captureCount;\n`
        + fs.readFileSync(args.path, 'utf8').replace(
          '  return buildCoachBookingReadModel({',
          '  captureCount++; return buildCoachBookingReadModel({'),
      loader: 'js',
    }));
  },
};
const bundled = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { initializeCoachApp } from './js/coach/app.js';
    export { renderCoachPage } from './js/coach/render.js';
    export { renderDragCalendar, renderCalendarAvailability } from './js/coach/availability/render.js';
    export { renderCoachSlots } from './js/coach/bookings/render.js';
    export { renderCoachBookingRequests } from './js/coach/bookings/request-render.js';
    export { renderExceptionDragCalendar, renderExceptionCalendarAvailability } from './js/coach/bookings/calendar-render.js';
    export { handleCoachBookingFilterAction } from './js/coach/bookings/controls.js';
    export { readCaptureCount } from './js/coach/bookings/read-model.js';
    export { fixture, readScheduleState, readAvailabilityChanges, readProfileState } from './js/core/state.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'renderProbe',
  plugins: [probe],
})).outputFiles[0].text;
const errors = [], virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
  url: 'https://cleanup.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  beforeParse(w) {
    const NativeDate = w.Date;
    w.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ['2026-12-10T12:00:00-07:00'])); }
      static now() { return new NativeDate('2026-12-10T12:00:00-07:00').getTime(); }
    };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  },
});
try {
  const w = dom.window, d = w.document;
  w.eval(bundled);
  const api = w.renderProbe, controller = api.initializeCoachApp();
  // Availability and bookings may display different weeks; never share their scopes.
  d.getElementById('exceptionCalendarWeekStart').value = '2026-12-21';
  api.renderExceptionDragCalendar();
  const originalSlots = api.readScheduleState().slots;
  const probeBooking = date => ({ id: `scoped-${date}`, coachId: 'maya', date, start: '10:07', end: '10:39', location: 'Zoom', booked: true, status: 'Booked', lessonDuration: 32, lessonPrice: 77, student: { name: `Student ${date}`, email: 'scope@test.local' } });
  api.fixture.installDraftSlots([...originalSlots, probeBooking(d.getElementById('calendarWeekStart').value), probeBooking('2026-12-21')]);
  const business = () => JSON.stringify({ schedule: api.readScheduleState(), changes: api.readAvailabilityChanges(), profile: api.readProfileState(), storage: { ...w.localStorage } });
  const surfaces = () => ['coachSlots', 'coachRequestRecords', 'coachPendingBadge', 'exceptionDragCalendar', 'dragCalendar']
    .map(id => d.getElementById(id).outerHTML);
  for (const buildCalendars of [false, true]) {
    // Reference behavior: each public renderer still works independently.
    api.renderCoachSlots(); api.renderCoachBookingRequests();
    if (buildCalendars) { api.renderExceptionDragCalendar(); api.renderDragCalendar(); }
    else { api.renderExceptionCalendarAvailability(); api.renderCalendarAvailability(); }
    const expected = surfaces(), before = business(), count = api.readCaptureCount();
    api.renderCoachPage({ buildCalendars });
    const captures = api.readCaptureCount() - count;
    console.log(`renderCoachPage(buildCalendars=${buildCalendars}): ${captures} read-model captures`);
    assert.equal(captures, 2, 'One shared booking model plus one independent availability-week model, without a cross-call cache');
    assert.deepEqual(surfaces(), expected, 'All booking surfaces retain the independent-render output');
    assert.equal(business(), before, 'Paint does not write business, history, draft or storage');
  }
  let count = api.readCaptureCount();
  api.handleCoachBookingFilterAction({ target: d.getElementById('coachBookingListSummary') });
  assert.equal(api.readCaptureCount(), count, 'An unrelated delegated click does not construct an unused model');
  // Real facts arriving between calls must be visible; this forbids memoization.
  const booking = { id: 'fresh-after-render', coachId: 'maya', date: '2026-12-14', start: '10:07', end: '10:39', location: 'Zoom', booked: true, status: 'Booked', lessonDuration: 32, lessonPrice: 77, student: { name: 'Fresh Student', email: 'fresh@test.local' } };
  api.fixture.installDraftSlots([booking]);
  count = api.readCaptureCount(); api.renderCoachSlots();
  assert.equal(api.readCaptureCount(), count + 1);
  assert(d.getElementById('coachSlots').textContent.includes('Fresh Student'));
  count = api.readCaptureCount(); api.renderExceptionDragCalendar();
  assert.equal(api.readCaptureCount(), count + 1, 'Standalone grid rebuild still captures after building its grid');
  controller.destroy();
  assert.deepEqual(errors, []);
  console.log('Frontend cleanup PASS: consistent page projection, fresh standalone entry points, unrelated-click short circuit and zero render business writes.');
} finally { dom.window.close(); }
