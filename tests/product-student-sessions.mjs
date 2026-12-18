import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { offerSessionsView } from '../js/student/offer-sessions.js';
import { renderToStaticMarkup } from 'react-dom/server';
const offerSessionsHtml = offer => renderToStaticMarkup(offerSessionsView(offer));

// DTO-only injected transport. B owns session matching/eligibility and tests it
// separately; this test must neither copy those rules nor change shared fixtures.
const hostileName = '<img id="session-injection" src=x onerror="alert(1)"> ' + '很长的外部场次名称'.repeat(45);
const first = { sessionId: 'session-one', name: hostileName, start: '08:00', end: '11:00', rinkId: 'rink-one', ticketPrice: 20 };
const second = { sessionId: 'session-two', name: '另一场次', start: '09:00', end: '12:00', rinkId: 'rink-one', ticketPrice: 0 };
const third = { sessionId: 'session-three', name: '未提供票价的场次', start: '08:30', end: '12:00', rinkId: 'rink-one' };
const base = { id: 'real-source', sourceSlotId: 'real-source', coachId: 'coach-real', date: '2035-01-08', start: '09:05', end: '09:35', location: 'Real Rink', lessonId: 'lesson-30', lessonName: 'Thirty', duration: 30, price: 73, matchingSessions: [first, second, third], iceTicketIncluded: false };
const before = JSON.stringify(base);
assert.equal(offerSessionsHtml(null), '');
assert.equal(offerSessionsHtml({ date: base.date, start: base.start, end: base.end, hasOpenSlot: true }), '');
assert.equal(offerSessionsHtml({ ...base, matchingSessions: [] }), '');
assert.equal(offerSessionsHtml({ ...base, location: 'Zoom' }), '', 'Zoom must not display physical sessions, even if a malformed packet carries them.');
assert(!offerSessionsHtml({ ...base, matchingSessions: undefined }).includes('场次'));
assert.equal(JSON.stringify(base), before, 'Summary generation cannot alter the offer or its price.');

const bundle = (await build({ stdin: { contents: `import { ready } from './js/student-entry.js'; export const boot = ready.then(async started => ({ started, ...await import('./js/student/app.js'), ...await import('./js/student/render.js'), ...await import('./js/student/booking-actions.js'), ...await import('./js/student/remote-actions.js') }));`, resolveDir: path.resolve('.') }, bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'studentTest' })).outputFiles[0].text;
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const user = { id: 'student-one', name: 'Real Student', email: 'student@test.local', role: 'student', status: 'active' };
const now = '2035-01-01T15:00:00Z';
const response = data => ({ status: 200, ok: true, headers: { get: name => name === 'content-type' ? 'application/json' : name === 'x-product-service' ? '1' : null }, text: async () => JSON.stringify(data) });
async function page(anonymous = false) {
  let revision = 1, availabilityReads = 0, resolveQuery;
  let offers = [base, { ...base, lessonId: 'lesson-45', lessonName: 'Forty Five', duration: 45, end: '09:50', price: 92, matchingSessions: [{ ...second, name: '仅45分钟课程的对应场次', ticketPrice: 25 }] }, { ...base, id: 'zoom-source', sourceSlotId: 'zoom-source', location: 'Zoom', start: '13:00', end: '13:30', matchingSessions: [] }, { ...base, id: 'empty-source', sourceSlotId: 'empty-source', start: '14:00', end: '14:30', matchingSessions: [] }];
  let bookings = []; const sent = [], errors = [];
  const data = () => ({ schemaVersion: 1,
    coachProfiles: anonymous ? {} : { 'coach-real': { id: 'coach-real', name: 'Real Coach', subject: 'Skating', homeRink: 'Real Rink', servedRinks: ['Real Rink'], rate: 73, lessonOptions: [{ id: 'lesson-30', name: 'Thirty', duration: 30, price: 73 }, { id: 'lesson-45', name: 'Forty Five', duration: 45, price: 92 }] } },
    slots: anonymous ? [] : [...bookings, ...offers.map((offer, index) => ({ ...offer, id: `offer-view-${index}`, availabilityLocation: offer.location, booked: false, offeredLessonIds: [offer.lessonId] }))],
    availability: anonymous ? [{ date: base.date, start: '10:00', end: '10:30', hasOpenSlot: true }] : offers,
    availabilityWindow: { start: '2035-01-01', end: '2035-01-31' },
    scheduling: { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [] }, blockedExceptions: [], bookingRequests: [], rinks: anonymous ? [] : [{ id: 'rink-one', name: 'Real Rink', active: true }], freestyleSessions: [], studentProfile: { version: 0 }, waitlist: [],
  });
  const fetch = async (url, options = {}) => {
    const route = new URL(url).pathname;
    if (route === '/api/auth/session') return response({ service: true, user: anonymous ? null : user, csrfToken: anonymous ? null : 'csrf' });
    if (route === '/api/bootstrap') return response({ service: true, user: anonymous ? null : user, revision, data: data(), capabilities: { timeZone: 'America/Phoenix' } });
    if (route === '/api/availability') { availabilityReads++; return new Promise(resolve => { resolveQuery = () => resolve(response({ ok: true, revision, slots: [{ ...base, id: 'outside-source', sourceSlotId: 'outside-source', date: '2035-02-05' }] })); }); }
    if (route === '/api/commands') {
      const command = JSON.parse(options.body); sent.push(command);
      assert.equal(command.type, 'book');
      const offer = offers.find(offer => offer.sourceSlotId === command.payload.slotId && offer.lessonId === command.payload.lessonId);
      assert(offer, 'Book must use real source and offered lesson.');
      bookings = [{ id: 'booked-one', coachId: offer.coachId, date: offer.date, start: offer.start, end: offer.end, location: offer.location, booked: true, status: 'Booked', student: { name: user.name, email: user.email, note: command.payload.note }, lessonId: offer.lessonId, lessonName: offer.lessonName, lessonDuration: offer.duration, lessonPrice: offer.price }];
      offers = offers.filter(item => item.sourceSlotId !== offer.sourceSlotId); revision++;
      return response({ ok: true, revision, result: { bookingId: 'booked-one', undoToken: 'undo' }, data: data() });
    }
    throw Error(`Unexpected request ${route}`);
  };
  const vc = new VirtualConsole(); vc.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error); });
  const dom = new JSDOM(html, { url: 'https://student.test/student/index.html?access=full', runScripts: 'outside-only', virtualConsole: vc });
  const w = dom.window, NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return new NativeDate(now).getTime(); } };
  w.fetch = fetch; w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.eval(bundle); const api = await w.studentTest.boot; assert(api.started.ok, JSON.stringify(api.started));
  return { dom, w, doc: w.document, api, sent, errors, get reads() { return availabilityReads; }, resolve() { resolveQuery(); }, bookings: () => bookings };
}
const main = await page();
const { doc, w, api } = main;
const $ = selector => { const element = doc.querySelector(selector); assert(element, selector); return element; };
const chooseDate = date => confirmStudentDate(doc, date);
chooseDate(base.date);
const times = [...doc.querySelectorAll('.student-time-option')];
times[0].click();
let options = [...doc.querySelectorAll('#studentSlotOptionsList [data-action="book"]')];
const thirty = options.find(option => option.dataset.lessonId === 'lesson-30');
const fortyFive = options.find(option => option.dataset.lessonId === 'lesson-45');
assert(thirty.textContent.includes(hostileName));
assert.equal(thirty.querySelectorAll('.student-offer-session').length, 3, 'All supplied matches must be listed; no first-session choice.');
assert(thirty.textContent.includes('08:00–11:00'));
assert(thirty.textContent.includes('冰票价格：$20'));
assert(thirty.textContent.includes('冰票价格：$0'), 'A supplied zero ticket price must be shown.');
assert(thirty.textContent.includes('未提供票价的场次'));
assert(!thirty.textContent.includes('$undefined'));
assert(thirty.textContent.includes('课费不含冰票，冰票另购'));
assert.equal(thirty.querySelector('input, select, a'), null, 'No purchase or implicit session selection controls.');
assert(!doc.querySelector('#session-injection'), 'Long external session names are text, never DOM tags.');
assert.equal(fortyFive.querySelectorAll('.student-offer-session').length, 1);
assert(!fortyFive.textContent.includes(hostileName), 'Session metadata belongs to the selected lesson, not the merged view row.');
fortyFive.click();
assert($('#studentBookingSessions').textContent.includes('仅45分钟课程的对应场次'));
assert($('#dialogTitle').textContent.includes('$92'));
$('#closeDialog').click();
// Open the physical 30-minute confirmation through the normal calendar path.
times[0].click();
$('#studentSlotOptionsList [data-lesson-id="lesson-30"]').click();
assert.equal($('#studentBookingSessions').hidden, false);
assert.equal($('#studentBookingSessions').querySelectorAll('.student-offer-session').length, 3);
assert($('#dialogTitle').textContent.includes('$73'));
assert(!$('#dialogTitle').textContent.includes('$93'));
$('#bookingForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
for (let i = 0; i < 20 && api.studentCommands.read().busy; i++) await new Promise(resolve => setTimeout(resolve, 2));
assert.equal(main.sent.length, 1);
assert.equal(main.sent[0].payload.slotId, 'real-source');
assert.equal(main.sent[0].payload.lessonId, 'lesson-30');
assert.equal(main.sent[0].payload.start, '09:05');
assert.equal(main.sent[0].payload.location, 'Real Rink');
assert(!Object.keys(main.sent[0].payload).some(key => /session|ticket|price|capacity/i.test(key)), 'No purchase, ticket cost or capacity fields in the booking command.');
assert.equal(main.bookings()[0].lessonPrice, 73);
// Contact-only modification must not show a stale previously selected offer.
api.openModifyBookingDialog('booked-one'); assert($('#studentBookingSessions').hidden); assert.equal($('#studentBookingSessions').textContent, ''); $('#closeDialog').click();
$('[data-view-mode="day"]').click();
for (const start of ['13:00', '14:00']) {
  const time = [...doc.querySelectorAll('#studentDayAvailability .calendar-time')].find(element => element.textContent === start);
  const button = time?.nextElementSibling.querySelector('.student-day-course');
  assert(button); button.click();
  assert($('#bookingDialog').open, 'A concrete day choice enters confirmation directly.');
  assert(!$('#studentSlotOptionsDialog').open);
  assert($('#studentBookingSessions').hidden); assert.equal($('#studentBookingSessions').textContent, ''); $('#closeDialog').click();
}
$('[data-view-mode="week"]').click();
// Querying another window is explicit; pending/unloaded DOM does not invent a session.
chooseDate('2035-02-05');
assert.equal(main.reads, 1);
assert(!$('#studentSlots').textContent.includes(hostileName));
for (let i = 0; i < 3; i++) api.renderStudentSlots();
assert.equal(main.reads, 1, 'Rendering session information cannot start another request.');
main.resolve(); await new Promise(resolve => setTimeout(resolve, 5));
$('.student-time-option').click();
assert($('#studentSlotOptionsList').textContent.includes(hostileName), 'Outside-window DTOs retain the same session summary.');
assert.equal(main.reads, 1);
const safety = $('#studentSafetyNote'), privacy = doc.getElementById(safety.getAttribute('aria-describedby'));
assert.equal(safety.getAttribute('aria-describedby'), 'studentSafetyPrivacy');
assert(privacy && $('#studentAccountForm').contains(privacy), 'Safety privacy hint is associated with this account form.');
assert.equal(safety.placeholder, '例如：需要注意的健康或安全事项');
assert.equal(privacy.textContent.trim(), '仅自己可见', 'Concise hint retains explicit private-only semantics.');
assert(!safety.placeholder.includes('教练需要提前知道'));
assert.equal(main.errors.length, 0, main.errors.map(String).join('\n'));
api.initializeStudentApp().destroy(); w.close();
const guest = await page(true);
assert(guest.doc.querySelector('.public-calendar-card'));
assert(!guest.doc.querySelector('#studentSlots').textContent.includes('Freestyle'));
assert(!guest.doc.querySelector('#studentSlots').textContent.includes(hostileName));
assert(guest.doc.querySelector('#studentBookingSessions').hidden);
assert.equal(guest.reads, 0); assert.equal(guest.sent.length, 0);
assert.equal(guest.errors.length, 0);
guest.api.initializeStudentApp().destroy(); guest.w.close();
console.log('Student session DTO presentation PASS (mock transport/jsdom): per-lesson and multiple matches, optional/zero ticket price, unchanged lesson charge/source payload, Zoom/empty/anonymous/unloaded isolation, safe long names, outside-window read purity and explicit private safety-note wording.');
