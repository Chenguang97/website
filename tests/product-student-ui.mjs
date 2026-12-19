import { confirmHistoryDate } from './navigation-support/history-date.mjs';
import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from 'esbuild';
import { setup, open, profile, date, now } from './product-domain-support/fixture.mjs';
import { answerConfirmDialog } from './fixtures/confirm-dialog.mjs';

// Real B domain handlers + C client/owner, with an injected in-process fetch.
// This is jsdom/mock transport, not HTTP/cookie/browser verification.
const fixture = setup({ coachProfiles: { coach1: profile('<img id="external-name" src=x>'), coach2: profile('Other Coach') }, slots: [open('minute-source', '09:05', '17:00')] });
const { store, service, command } = fixture;
let actor = store.findUserById('s1'), failMode = '', delayed = null, transportNow = now, failOnCoach = null;
const commands = [], queries = [];
function response(status, data) { return { status, ok: status >= 200 && status < 300, headers: { get: name => name === 'content-type' ? 'application/json' : name === 'x-product-service' ? '1' : null }, text: async () => JSON.stringify(data) }; }
const fetch = async (url, options = {}) => {
  const parsed = new URL(url), payload = options.body ? JSON.parse(options.body) : {};
  try {
    if (parsed.pathname === '/api/auth/session') return response(200, { service: true, user: actor, csrfToken: 'test-csrf' });
    if (parsed.pathname === '/api/bootstrap') return response(200, service.bootstrap(actor, transportNow));
    if (parsed.pathname === '/api/availability') { queries.push(Object.fromEntries(parsed.searchParams)); return response(200, service.availability(actor, Object.fromEntries(parsed.searchParams), transportNow)); }
    if (parsed.pathname === '/api/commands') {
      commands.push(payload);
      if (payload.type === 'create-request' && payload.payload.coachId === failOnCoach) { failOnCoach = null; return response(409, { ok: false, code: 'revision-conflict', message: 'Second coach requires refresh' }); }
      if (failMode === '409') { failMode = ''; return response(409, { ok: false, code: 'revision-conflict', message: 'Refresh required' }); }
      const result = service.execute(actor, payload, transportNow);
      if (failMode === 'lost') { failMode = ''; throw Error('Response lost after commit'); }
      if (failMode === 'delay') { failMode = ''; return new Promise((resolve) => { delayed = () => resolve(response(200, result)); }); }
      return response(200, result);
    }
    return response(404, { ok: false, code: 'not-found', message: 'Unknown test endpoint' });
  } catch (error) { if (!error.code) throw error; return response(error.status || 422, { ok: false, code: error.code, message: error.message }); }
};
const bundled = await build({ stdin: { contents: `import { ready } from './js/student-entry.js'; export const boot = ready.then(async started => ({ started, ...await import('./js/student/app.js'), ...await import('./js/student/remote-actions.js'), ...await import('./js/core/state.js'), ...await import('./js/student/render.js') }));`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'studentTest' });
const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error); });
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const dom = new JSDOM(html, { url: 'https://student.test/student/index.html?coach=coach1&access=full', runScripts: 'outside-only', virtualConsole: vc });
const w = dom.window, doc = w.document, NativeDate = w.Date;
w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now.toISOString()])); } static now() { return now.getTime(); } };
w.fetch = fetch; w.confirm = () => assert.fail('Native confirm must not be used');
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
w.HTMLElement.prototype.scrollIntoView = () => {};
w.localStorage.setItem('ice-skating-coach-booking-slots-v12', 'legacy-data-must-survive');
w.eval(bundled.outputFiles[0].text); const api = await w.studentTest.boot;
assert(api.started.ok, JSON.stringify({ started:api.started, text:doc.querySelector('.service-gate')?.textContent, errors:errors.map(String) }));
const $ = (selector) => { const el = doc.querySelector(selector); assert(el, `Missing ${selector}`); return el; };
const change = (selector, value) => { const el = $(selector); if (el.type === 'checkbox') el.checked = value; else el.value = value; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const submit = (selector) => $(selector).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const settled = async () => { for (let i = 0; i < 35; i++) { await new Promise(resolve => setTimeout(resolve, 2)); if (!api.studentCommands.read().busy) { await Promise.resolve(); return; } } throw Error('Operation did not settle'); };
confirmStudentDate(doc, date); await settled();
assert(doc.querySelector('[data-action="choose-time"][data-start="09:05"]')?.dataset.ids, 'Original minute offer must remain independently selectable on the uniform time axis.');
assert([...doc.querySelectorAll('.calendar-time')].some(el => el.textContent === '09:15'), '15-minute offer must remain visible.');
assert(!doc.querySelector('#external-name'), 'External names must never become HTML nodes.');
$('[data-view-mode="day"]').click();
assert(!doc.querySelector('#external-name'), 'Day coach summaries must render external names as text.');
$('[data-view-mode="week"]').click();
assert.equal([...doc.querySelectorAll('input[name="studentCoachFilter"]:checked')].filter(el => el.value !== 'all').length, 1);
// Navigation initiates loading; render alone never fetches. Unloaded is distinct from empty.
const previousQueries = queries.length;
confirmStudentDate(doc, '2035-02-12');
assert($('#studentQueryMessage').textContent.includes('正在查询'));
assert($('#studentSlots').textContent.includes('尚未取得'));
await new Promise(resolve => setTimeout(resolve, 10));
assert.equal(queries.length, previousQueries + 1);
for (let i = 0; i < 4; i++) api.renderStudentSlots();
assert.equal(queries.length, previousQueries + 1, 'Pure render must never start another query.');
confirmStudentDate(doc, date);
const start = $('.student-time-option'); start.click();
assert($('#studentSlotOptionsDialog').open);
$('#studentSlotOptionsList [data-action="book"]').click();
assert($('#bookingDialog').open); assert.equal($('#studentEmail').value, actor.email); assert($('#studentEmail').readOnly);
assert($('#studentEmailLabel').classList.contains('is-hidden')); assert($('#studentEmail').disabled); assert(!$('#studentEmail').required);
const beforeCancel = commands.length;
$('#closeDialog').click(); assert(!$('#bookingDialog').open); assert.equal(commands.length, beforeCancel);
$('#studentSlotOptionsList [data-action="book"]').click();
$('#bookingForSelf').checked = false; $('#bookingForSelf').dispatchEvent(new w.Event('change', { bubbles: true }));
assert($('#studentName').required); assert($('#studentEmail').disabled); $('#studentName').value = '';
submit('#bookingForm'); await settled(); assert.equal(commands.length, beforeCancel, 'Missing other attendee must not submit');
change('#studentName', 'Existing other attendee');
$('#bookingForSelf').checked = true; $('#bookingForSelf').dispatchEvent(new w.Event('change', { bubbles: true }));
$('#studentEmail').value = 'tampered@example.test';
change('#studentNote', 'A real booking note');
failMode = 'lost'; submit('#bookingForm'); submit('#bookingForm'); await settled();
assert.equal(commands.filter(command => command.type === 'book').length, 1, 'Double submit must not create a second command.');
const originalCommand = JSON.stringify(commands[0]);
assert.equal(commands[0].payload.slotId, 'minute-source'); assert(!commands[0].payload.slotId.startsWith('view-')); assert.equal(commands[0].payload.start, '09:05');
assert.equal(api.studentCommands.read().last.committed, 'unknown'); assert.equal($('#studentNote').value, 'A real booking note');
assert($('#bookingDialog [data-student-service="retry"]'), 'Retry must be reachable inside the modal.');
$('#bookingDialog [data-student-service="retry"]').click(); await settled();
assert.equal(JSON.stringify(commands[1]), originalCommand, 'Retry uses exact same immutable command/key/revision.');
assert(!$('#bookingDialog').open);
let booked = store.readWorkspace().data.slots.find(slot => slot.booked && slot.studentUserId === 's1'); assert(booked);
assert.equal(booked.student.email, actor.email); assert(!Object.hasOwn(commands[0].payload, 'email'));
const bookingId = booked.id, price = booked.lessonPrice;
$('[data-student-panel="studentBookingsPanel"]').click();
confirmHistoryDate(doc, booked.date);
assert($(`[data-action="modify-student-booking"][data-id="${bookingId}"]`));
$(`[data-action="modify-student-booking"][data-id="${bookingId}"]`).click(); change('#studentNote', 'Edited contact note'); submit('#bookingForm'); await settled();
booked = store.readWorkspace().data.slots.find(slot => slot.id === bookingId); assert.equal(booked.student.note, 'Edited contact note'); assert.equal(booked.lessonPrice, price);
// Ordinary move follows real offered source/start, preserving original until commit.
$(`[data-action="student-reschedule"][data-id="${bookingId}"]`).click(); await new Promise(resolve => setTimeout(resolve, 10));
assert(queries.length); assert($('#studentChangeOffer').options.length);
$('#studentChangeOffer').value = '0'; submit('#studentChangeForm'); await settled();
assert(!$('#studentChangeDialog').open);
assert.equal(store.readWorkspace().data.slots.find(slot => slot.id === bookingId).lessonPrice, price);
// Private profile submit retains edits made after the synchronous command capture.
change('#studentAccountPhone', '555-1000'); change('#studentParticipantKind', 'adult'); change('#studentSafetyNote', 'Private health');
failMode = 'delay'; submit('#studentAccountForm');
assert(delayed); change('#studentAccountPhone', '555-2000'); delayed(); await settled();
assert.equal(store.readWorkspace().data.studentProfiles.s1.contact.phone, '555-1000');
assert.equal($('#studentAccountPhone').value, '555-2000'); assert.equal($('#studentAccountForm').dataset.dirty, 'true');
const mounted = api.initializeStudentApp(); mounted.destroy(); api.initializeStudentApp();
assert.equal($('#studentAccountPhone').value, '555-2000', 'Destroy/reinit must retain private account draft.');
submit('#studentAccountForm'); await settled(); assert.equal(store.readWorkspace().data.studentProfiles.s1.contact.phone, '555-2000');
// A conflict does not replay; explicit refresh leaves draft and enables a new deliberate submit.
change('#studentAccountPhone', '480-555-0222'); failMode = '409'; submit('#studentAccountForm'); await settled();
const attempts = commands.length; assert(api.studentCommands.read().blocked);
await api.studentCommands.refresh(); assert.equal(commands.length, attempts); assert.equal($('#studentAccountPhone').value, '480-555-0222');
submit('#studentAccountForm'); await settled(); assert.equal(store.readWorkspace().data.studentProfiles.s1.contact.phone, '480-555-0222');
// Actual request state machine, both parties' versions, and original booking protection.
$(`[data-action="student-negotiate"][data-id="${bookingId}"]`).click();
change('#studentRequestDate', '2035-01-09'); change('#studentRequestStart', '12:00'); change('#studentRequestEnd', '12:30'); change('#studentRequestPrice', '87');
submit('#studentRequestForm'); await settled();
let request = store.readWorkspace().data.bookingRequests.at(-1); assert(request);
assert.equal(store.readWorkspace().data.slots.find(slot => slot.id === bookingId).lessonPrice, price);
command('c1', 'propose-request', { requestId: request.id, proposal: { price: 91 } });
await api.studentCommands.refresh();
request = store.readWorkspace().data.bookingRequests.at(-1); assert.equal(request.proposal.version, 2);
$(`[data-action="student-request-accept"][data-id="${request.id}"]`).click(); await settled();
booked = store.readWorkspace().data.slots.find(slot => slot.id === bookingId); assert.equal(booked.lessonPrice, 91);
// Candidate no-hold, waitlist durable subscription/unsubscription, no outgoing delivery.
$(' [data-student-panel="studentBookPanel"]'.trim()).click();
$('[data-action="subscribe-opening"]').click(); change('#studentWaitlistDate', '2035-01-10'); change('#studentWaitlistStart', '10:00'); change('#studentWaitlistEnd', '11:00'); assert.equal(doc.querySelector('[data-student-end-day]'), null, 'No separate 24:00 toggle remains'); assert.equal($('#studentWaitlistEnd').options[$('#studentWaitlistEnd').options.length - 1].value, '24:00', '24:00 is the last end option'); assert.equal($('#studentWaitlistEnd').options[1].value, '10:15', 'End options start after the chosen start'); change('#studentWaitlistEnd', '24:00'); assert.equal($('#studentWaitlistEnd').value, '24:00'); change('#studentWaitlistEnd', '11:00'); submit('#studentWaitlistForm'); await settled();
assert.equal(store.readWorkspace().data.waitlist.length, 1);
$('[data-student-panel="studentBookingsPanel"]').click();
$('[data-action="student-waitlist-remove"]').click(); await settled(); assert.equal(store.readWorkspace().data.waitlist.length, 0);
$(`[data-action="cancel-student-booking"][data-id="${bookingId}"]`).click(); assert.match(answerConfirmDialog(doc), /确定要取消/); await settled();
assert.equal(store.readWorkspace().data.slots.find(slot => slot.id === bookingId).status, 'Cancelled');
$('[data-student-service="undo"]').click(); await settled(); assert.equal(store.readWorkspace().data.slots.find(slot => slot.id === bookingId).status, 'Booked');
// Full message/propose/extend/end UI, preserving drafts through unrelated refresh.
$('[data-action="new-student-request"]').click();
change('#studentRequestDate', '2035-01-12'); change('#studentRequestStart', '14:00'); change('#studentRequestEnd', '14:30'); change('#studentRequestPrice', '80'); submit('#studentRequestForm'); await settled();
let ongoing = store.readWorkspace().data.bookingRequests.at(-1);
assert.equal($('[data-student-request-detail]').dataset.studentRequestDetail, ongoing.id, 'A newly created request opens its conversation.');
let messageForm = $(`form[data-student-request-message="${ongoing.id}"]`);
messageForm.elements.message.value = 'Unsent message survives refresh';
await api.studentCommands.refresh();
messageForm = $(`form[data-student-request-message="${ongoing.id}"]`);
assert.equal(messageForm.elements.message.value, 'Unsent message survives refresh');
submit(`form[data-student-request-message="${ongoing.id}"]`); await settled();
assert(store.readWorkspace().data.bookingRequests.at(-1).events.some(event => event.message === 'Unsent message survives refresh'));
$(`[data-action="student-request-propose"][data-id="${ongoing.id}"]`).click(); change('#studentRequestPrice', '82'); submit('#studentRequestForm'); await settled();
assert.equal(store.readWorkspace().data.bookingRequests.at(-1).proposal.price, 82);
$(`[data-action="student-request-extend"][data-id="${ongoing.id}"]`).click(); await settled();
assert(commands.some(command => command.type === 'extend-request'));
$(`[data-action="student-request-end"][data-id="${ongoing.id}"]`).click(); await settled();
assert.equal(store.readWorkspace().data.bookingRequests.at(-1).status, 'negotiating', 'Ending first asks for confirmation');
assert.match(answerConfirmDialog(doc, 'cancel'), /已有预约不受影响/); await settled();
assert.equal(store.readWorkspace().data.bookingRequests.at(-1).status, 'negotiating', '继续商议 keeps the request open');
$(`[data-action="student-request-end"][data-id="${ongoing.id}"]`).click(); answerConfirmDialog(doc); await settled();
assert.equal(store.readWorkspace().data.bookingRequests.at(-1).status, 'ended');
assert($('[data-student-request-history]').open && $(`[data-student-request-history] [data-student-request-select="${ongoing.id}"]`).classList.contains('is-selected'), 'Ended request moves into the opened history section');
// Batch proposals choose real course/location/price for each coach. A partial
// failure does not silently resend already successful parties after refresh.
$('[data-student-panel="studentBookPanel"]').click();
for (const option of $('#multiCoachRequestTargets').options) option.selected = true;
$('[data-action="send-multi-coach-request"]').click();
change('#studentRequestDate', '2035-01-13'); change('#studentRequestStart', '14:00'); change('#studentRequestEnd', '14:30');
assert.equal(doc.querySelectorAll('[data-batch-coach]').length, 2);
failOnCoach = 'coach2'; submit('#studentRequestForm'); await settled();
const firstCount = store.readWorkspace().data.bookingRequests.filter(request => request.proposal.date === '2035-01-13').length;
assert.equal(firstCount, 1); assert($('#studentBatchResults').textContent.includes('未完成提交'));
await api.studentCommands.refresh(); submit('#studentRequestForm'); await settled();
assert.equal(store.readWorkspace().data.bookingRequests.filter(request => request.proposal.date === '2035-01-13').length, 2);
// Expiry is projected by the real server state machine; no fake expire endpoint.
transportNow = new Date('2035-01-05T15:00:00Z'); await api.studentCommands.refresh();
assert($('#studentRequests').textContent.includes('已到期'));
assert.equal(doc.querySelectorAll('[data-action="student-request-accept"]').length, 0);
assert.equal(w.localStorage.getItem('ice-skating-coach-booking-slots-v12'), 'legacy-data-must-survive');
assert(!JSON.stringify(service.bootstrap(store.findUserById('c1'), now)).includes('Private health'));
assert.equal(errors.length, 0, errors.map(String).join('\n'));
// Live session expiry quarantines old private panes, preserving in-memory
// receipts/drafts until the user explicitly reloads or follows login.
actor = null;
await api.studentCommands.refresh();
assert([...doc.querySelectorAll('.student-tab-panel')].every(panel => panel.hidden));
assert.equal($('[data-student-service="reload"]').hidden, false);
const expiredAttempts = commands.length;
assert.equal((await api.studentCommands.run('book', {})).ok, false);
assert.equal(commands.length, expiredAttempts);
api.initializeStudentApp().destroy(); w.close();
// A fresh anonymous document receives flags only and cannot inherit demo people.
actor = null; transportNow = now;
const guest = new JSDOM(html, { url: 'https://student.test/student/index.html?access=full&coach=coach1', runScripts: 'outside-only', virtualConsole: vc });
guest.window.fetch = fetch;
guest.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
guest.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
guest.window.HTMLElement.prototype.scrollIntoView = () => {};
guest.window.eval(bundled.outputFiles[0].text);
const guestApi = await guest.window.studentTest.boot;
assert(guestApi.started.ok);
assert(guest.window.document.querySelector('.public-calendar-card'));
assert(guest.window.document.querySelector('#studentControls').classList.contains('is-hidden'));
assert.equal(guest.window.document.querySelector('#studentAccountName').value, '');
assert.equal(guest.window.document.querySelector('#studentAccountSave').disabled, true);
assert(!guest.window.document.querySelector('#studentSlots [data-action="choose-time"]'));
assert(!guest.window.document.querySelector('#studentSlots').textContent.includes('Real Coach'));
guestApi.initializeStudentApp().destroy(); guest.window.close();
console.log('Student UI PASS (jsdom + injected transport, real B/C modules): source/minute offers, awaited book/modify/cancel/undo, lost-response same-key retry, conflict draft rebase, private profile editing after submit, request price/version agreement and waitlist.');
