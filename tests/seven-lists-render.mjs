import { confirmHistoryDate } from './navigation-support/history-date.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { getRinkColor, getBookedRinkColor } from '../js/ui/location-colors.js';
import { getRinkColor as calendarSoft, getBookedRinkColor as calendarAccent } from '../js/coach/calendar-colors.js';

for (const [location,soft,accent] of [['Polar Ice Rink','#bbf7d0','#22c55e'],['Arcadia Ice Arena','#bfdbfe','#3b82f6'],['Oceanside Ice Arena','#fde68a','#f59e0b'],['Zoom','#bae6fd','#0ea5e9'],['constructor','#bbf7d0','#22c55e'],['__proto__','#bbf7d0','#22c55e']]) { assert.equal(getRinkColor(location),soft);assert.equal(getBookedRinkColor(location),accent); }
const locations = ['Polar Ice Rink', 'Arcadia Ice Arena', 'Oceanside Ice Arena', 'Zoom', 'Unlisted actual rink', ''];
const slots = locations.map((location, i) => ({ id: `list-${i}`, coachId: 'coach1', date: '2035-01-02', start: `${String(9 + i).padStart(2,'0')}:00`, end: `${String(9 + i).padStart(2,'0')}:30`, booked: true, studentUserId: 's1', student: { name: 'Student long name '.repeat(12), note: '<img src=x onerror=bad()> Long note '.repeat(20) }, lessonName: 'Real existing lesson', lessonPrice: i === 4 ? null : 60, lessonDuration: 30, location, availabilityLocation: 'Different advertised location', status: i === 2 ? 'Cancelled' : 'Booked' }));
slots.push({ ...slots[0], id: 'ended', date: '2034-12-30' });
const page = await freshStudentExperience({ fixture: setup({ slots }) });
const source = (await build({ stdin: { contents: `import {renderCoachSlots,renderCoachCalendarFilterSummary} from './js/coach/bookings/render.js';window.lists={renderCoachSlots,renderCoachCalendarFilterSummary};`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', platform: 'browser' })).outputFiles[0].text;
const coach = new JSDOM(fs.readFileSync('coach/index.html','utf8'), { runScripts: 'outside-only', url: 'https://lists.test/coach/' });
try {
  const { doc, api } = page;
  doc.querySelector('[data-student-panel="studentBookingsPanel"]').click();
  assert.equal(api.readStudentHistoryState().view, 'list');
  const records = [...doc.querySelectorAll('#studentOwnBookings .booking-list-card')];
  assert.deepEqual(records.map(node => node.dataset.bookingId).sort(), slots.filter(slot => slot.date === '2035-01-02').map(slot => slot.id).sort(), 'Only the six current-week records appear, with no duplicates.');
  const grouped = doc.querySelector('[data-booking-id="list-0"]').closest('.student-booking-section');
  assert(grouped.querySelector('time[datetime]')); assert.equal(grouped.querySelectorAll('.booking-list-card').length > 1, true, 'multiple same-day records remain distinct');
  const business = JSON.stringify(page.store.readWorkspace());
  coach.window.eval(source);
  const d = coach.window.document, c = coach.window.lists;
  const makeModel = (bookings, extra = {}) => ({ students: [], period: 'upcoming', bookings, groups: [...new Set(bookings.map(s => s.date))].map(date => ({date,slots:bookings.filter(s => s.date===date)})), booking: s => ({ status: s.id==='ended' ? '已结束' : s.status==='Cancelled' ? '已取消' : '已预约', past: s.id==='ended', cancelled: s.status==='Cancelled', cancellation: {allowed: s.id!=='ended'&&s.status!=='Cancelled'} }), activeChange: () => null, selectedStudents: [], hasStudentFilter: false, weekCount: 0, ...extra });
  c.renderCoachSlots(makeModel(slots));
  const reached = new Set();
  for (const date of [...new Set(slots.map(slot => slot.date))]) {
    confirmHistoryDate(doc, date);
    const actual = [...doc.querySelectorAll('#studentOwnBookings [data-booking-id]')].map(node => node.dataset.bookingId).sort();
    const expected = slots.filter(slot => slot.date === date).map(slot => slot.id).sort();
    assert.deepEqual(actual, expected, 'Each viewed week exposes exactly its own records.');
    actual.forEach(id => reached.add(id));
  }
  assert.deepEqual([...reached].sort(), slots.map(slot => slot.id).sort(), 'All history remains reachable across weeks.');
  for (const slot of slots) {
    confirmHistoryDate(doc, slot.date);
    const a = doc.querySelector(`[data-booking-id="${slot.id}"]`), b = d.querySelector(`[data-slot-id="${slot.id}"]`);
    for (const card of [a,b]) {
      assert(card); assert.equal(card.style.getPropertyValue('--booking-location-soft'), getRinkColor(slot.location));
      assert.equal(card.style.getPropertyValue('--booking-location-accent'), getBookedRinkColor(slot.location));
      assert.equal(card.querySelector('.booking-list-start').textContent, slot.start);
      assert.equal(card.querySelector('.booking-list-end').textContent, `至 ${slot.end}`);
      assert(card.querySelector('.booking-list-person h4').textContent);
      assert(card.querySelector('.booking-list-status').textContent, 'status always textual');
      assert(!card.querySelector('img'), 'untrusted notes stay text');
      assert(!card.querySelector('.booking-list-location').textContent.includes(slot.availabilityLocation));
      assert.equal(card.querySelector('.booking-list-location-icon').getAttribute('aria-hidden'), 'true');
      assert.equal(card.classList.contains('is-past'), slot.id==='ended');
    }
    assert.equal(getRinkColor(slot.location), calendarSoft(slot.location)); assert.equal(getBookedRinkColor(slot.location), calendarAccent(slot.location));
    if(slot.location==='Zoom') assert(a.querySelector('.booking-list-location-icon--video'));
    if(slot.id==='ended'||slot.status==='Cancelled') assert.equal(a.querySelector('[data-action="modify-student-booking"]'),null);
    else for(const action of ['modify-student-booking','student-reschedule','student-negotiate','cancel-student-booking']) assert(a.querySelector(`[data-action="${action}"][data-id="${slot.id}"]`));
    assert(b.querySelector(`[data-action="coach-booking-details"][data-id="${slot.id}"]`));
  }
  confirmHistoryDate(doc, slots[0].date);
  assert.equal(doc.querySelector('[data-booking-id="list-0"] [data-action="student-negotiate"]').textContent,'申请调整');
  assert.equal(doc.querySelector('[data-booking-id="list-4"] .booking-list-price').textContent,'价格暂未提供');
  assert.equal(d.querySelector('[data-slot-id="list-4"] .booking-list-price').textContent,'价格暂未提供');
  assert.equal(JSON.stringify(page.store.readWorkspace()),business,'render does not mutate business data');
  c.renderCoachSlots(makeModel([]));assert(d.querySelector('#coachSlots .empty-state'));
  // Actual delegated student commands and dialog reuse stay wired after structure changes.
  const opener = doc.querySelector('[data-booking-id="list-0"] [data-action="modify-student-booking"]');
  opener.click(); assert(doc.querySelector('dialog[open]'), 'existing modify action still reaches its dialog');
  c.renderCoachCalendarFilterSummary(makeModel([], {hasStudentFilter:true}));
  assert.equal(d.getElementById('coachCalendarFilterSummary').textContent, '本周共 0 条预约', 'Explicit-none displays the real zero week count; selected names belong to the picker.');
  assert(d.getElementById('coachCalendarFilterSummary').classList.contains('is-empty'));
  c.renderCoachCalendarFilterSummary(makeModel([]));
  assert.equal(d.getElementById('coachCalendarFilterSummary').textContent, '本周共 0 条预约');
  c.renderCoachCalendarFilterSummary(makeModel(slots, {weekCount: 4}));
  assert.equal(d.getElementById('coachCalendarFilterSummary').textContent, '本周共 4 条预约');
  assert(!d.getElementById('coachCalendarFilterSummary').classList.contains('is-empty'));
  console.log('seven-lists-render PASS: both role lists, all location mappings/fallback vs actual calendar functions, same-day records, textual status/past tone, safe long content, price fallback, action attributes/delegation, empty state and explicit-none summary; render leaves business data unchanged.');
} finally { await page.close();coach.window.close(); }

const empty = await freshStudentExperience({fixture:setup({slots:[]})});
try { empty.doc.querySelector('[data-student-panel="studentBookingsPanel"]').click(); assert(empty.doc.querySelector('#studentOwnBookings .empty-state'));assert.equal(empty.doc.querySelectorAll('#studentOwnBookings .booking-list-card').length,0); } finally { await empty.close(); }
