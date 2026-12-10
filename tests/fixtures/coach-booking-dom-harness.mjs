import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

// Freeze display locale's local zone as well as the instant for portable fixtures.
process.env.TZ = 'America/Phoenix';

export const bookingQueryEntry = `
  import { fixture, receivePublishedSchedule, readScheduleState } from './js/core/state.js';
  import { renderCoachSlots, renderCoachCalendarFilterSummary } from './js/coach/bookings/render.js';
  import { renderCoachBookingRequests } from './js/coach/bookings/request-render.js';
  import { renderExceptionDragCalendar } from './js/coach/bookings/calendar-render.js';
  import { renderAppliedCoachBookingStudentFilter, openCoachBookingStudentSearch, searchCoachBookingStudents, handleCoachBookingStudentKeydown, handleCoachBookingFilterAction } from './js/coach/bookings/controls.js';
  import { setBookingListPeriod } from './js/coach/bookings/view-state.js';
  import { setCoachRequestFilter, setSelectedCoachRequestId } from './js/coach/bookings/request-state.js';
  import { setAppliedCoachBookingStudentKeys, selectCoachBookingFilterScope } from './js/coach/bookings/filter-state.js';
  import { openCoachBookingStudentPicker, closeCoachBookingStudentPicker } from './js/coach/bookings/student-picker.js';
  window.queryTest = { fixture, receivePublishedSchedule, readScheduleState, renderCoachSlots, renderCoachCalendarFilterSummary,
    renderCoachBookingRequests, renderExceptionDragCalendar, renderAppliedCoachBookingStudentFilter,
    openCoachBookingStudentSearch, searchCoachBookingStudents, handleCoachBookingStudentKeydown, handleCoachBookingFilterAction,
    setBookingListPeriod, setCoachRequestFilter, setSelectedCoachRequestId, setAppliedCoachBookingStudentKeys,
    selectCoachBookingFilterScope, openCoachBookingStudentPicker, closeCoachBookingStudentPicker };
`;

export function exerciseBookingDisplays(source) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
    url: 'https://website.test/coach/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
    beforeParse(w) {
      const NativeDate = w.Date;
      w.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : ['2030-01-07T08:00:00'])); }
        static now() { return new NativeDate('2030-01-07T08:00:00').getTime(); }
      };
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = class { observe() {} disconnect() {} };
    },
  });
  try {
    const w = dom.window, d = w.document;
    w.eval(source);
    const api = w.queryTest;
    const booking = (id, date, student, extra = {}) => ({ id, coachId: 'maya', date, start: '09:00', end: '09:30', booked: true, student, location: 'Zoom', lessonName: 'Private', lessonPrice: 125.25, unknown: { stay: true }, ...extra });
    const slots = [
      booking('ada', '2030-01-07', { id: 'a', name: 'Ada', email: 'ada@test', note: 'Keep <text>' }),
      booking('bea', '2030-01-08', { id: 'b', name: 'Bea', email: 'bea@test' }, { location: 'Polar Ice Rink', availabilityLocation: 'Desert Ice Rink' }),
      booking('bea-later', '2030-01-14', { id: 'b', name: 'Bea', email: 'bea@test' }),
      booking('cancel', '2030-01-09', { id: 'c', name: 'Cancelled' }, { status: 'Cancelled' }),
      booking('past', '2030-01-06', { id: 'a', name: 'Ada' }),
      booking('foreign', '2030-01-07', { id: 'x', name: 'Foreign' }, { coachId: 'other' }),
      { id: 'open', coachId: 'maya', date: '2030-01-07', start: '09:30', end: '10:00', booked: false, location: 'Zoom' },
    ];
    const req = (id, extra = {}) => ({ id, coachId: 'maya', type: 'booking-change', bookingId: 'ada', student: { id: 'a', name: 'Ada', email: 'ada@test' }, status: 'negotiating', waitingFor: 'coach', createdAt: '2030-01-01T08:00:00Z', expiresAt: '2030-02-01T08:00:00Z', note: 'Discuss', events: [{ type: 'message', actorRole: 'student', message: 'Hello', at: '2030-01-02T08:00:00Z' }], proposal: { date: '2030-01-07', start: '09:00', end: '09:30', location: 'Zoom', price: 150, lessonName: 'Private', duration: 30 }, ...extra });
    const requests = [req('first'), req('tie'), req('new', { createdAt: '2030-01-03T08:00:00Z', waitingFor: 'student' }), req('expired', { expiresAt: '2030-01-01T00:00:00Z', student: { id: 'c', name: 'Cancelled' } }), req('conflict', { bookingId: 'bea', proposal: { date: '2030-01-07', start: '09:00', end: '09:30', location: 'Zoom', price: 100, duration: 30 }, student: { id: 'b', name: 'Bea', email: 'bea@test' } })];
    const planning = { configs: {}, weeklyTemplates: [], dateOverrides: [], blocks: [], locks: [] };
    api.receivePublishedSchedule({ slots, scheduling: planning, blockedExceptions: [] });
    api.fixture.installDraftSlots(slots);
    api.fixture.installDraftBlocked([{ id: 'block', coachId: 'maya', date: '2030-01-08', start: '09:15', end: '09:20' }]);
    api.fixture.installRequests(requests);
    d.getElementById('exceptionCalendarWeekStart').value = '2030-01-07';
    d.getElementById('calendarWeekStart').value = '2030-01-07';
    const result = [];
    const selectors = ['#coachSlots', '#coachBookingListSummary', '#coachBookingListSort', '#coachCalendarFilterSummary', '#coachRequestRecords', '#coachRequestDetailContent', '#coachRequestScopeCount', '#coachRequestStudentCount', '#coachRequestFilterBadge', '#coachPendingBadge', '#coachRequestNavBadge', '#coachBookingStudentPicker', '#exceptionDragCalendar'];
    function capture(label) {
      result.push({ label, nodes: selectors.map(selector => {
        const node = d.querySelector(selector);
        assert(node, selector);
        return { selector, htmlHash: crypto.createHash('sha256').update(node.outerHTML).digest('hex'), text: node.textContent.replace(/\s+/g, ' ').trim(), classes: [...node.querySelectorAll('[class]')].map(element => [element.tagName, element.getAttribute("class")]), fields: [...node.querySelectorAll("input, select, textarea")].map(field => ({ id: field.id, value: field.value, disabled: field.disabled, checked: field.checked })) };
      }) });
    }
    function render(label) {
      const before = JSON.stringify({ schedule: api.readScheduleState(), storage: { ...w.localStorage } });
      api.renderAppliedCoachBookingStudentFilter();
      assert.equal(JSON.stringify({ schedule: api.readScheduleState(), storage: { ...w.localStorage } }), before, 'Display must not write owner facts or storage');
      capture(label);
    }
    api.renderExceptionDragCalendar();
    render('upcoming-all');
    api.setAppliedCoachBookingStudentKeys(['id:b']);
    render('filtered-bea');
    api.setBookingListPeriod('past');
    api.setAppliedCoachBookingStudentKeys(null);
    render('past-all');
    api.setCoachRequestFilter('history');
    api.selectCoachBookingFilterScope('requestHistory');
    render('request-history');
    api.setCoachRequestFilter('coach');
    api.selectCoachBookingFilterScope('requests');
    api.setAppliedCoachBookingStudentKeys(['id:b']);
    api.setSelectedCoachRequestId('conflict');
    render('coach-pending-conflict');
    api.fixture.installRequests([...requests, req('latest', { createdAt: '2030-01-04T08:00:00Z', proposal: { ...requests[0].proposal, start: '10:00', end: '10:30' } })]);
    api.setBookingListPeriod('upcoming');
    api.setCoachRequestFilter('all');
    api.setAppliedCoachBookingStudentKeys(null);
    render('updated-request');
    api.openCoachBookingStudentSearch();
    capture('picker-open');
    const search = d.getElementById('coachBookingStudentSearch');
    search.value = 'Bea';
    api.searchCoachBookingStudents({ currentTarget: search });
    api.handleCoachBookingStudentKeydown({ key: 'ArrowDown', target: search, preventDefault() {} });
    capture('picker-search-highlight');
    api.handleCoachBookingFilterAction({ target: d.querySelector('[data-student-action="clear-draft"]') });
    api.handleCoachBookingFilterAction({ target: d.querySelector('[data-student-action="select-matches"]') });
    capture('picker-draft-only');
    api.handleCoachBookingFilterAction({ target: d.querySelector('[data-student-action="apply"]') });
    capture('picker-applied');
    assert.deepEqual(errors, []);
    return result;
  } finally { dom.window.close(); }
}
