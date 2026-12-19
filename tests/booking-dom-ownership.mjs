import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
import { answerConfirmDialog } from './fixtures/confirm-dialog.mjs';
const html = file => fs.readFileSync(file, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const compile = contents => build({ stdin: { contents, resolveDir: path.resolve('.') }, bundle: true, write: false, metafile: true, format: 'iife', globalName: 'bookingTest' });
const mapBundle = await compile(`export { bookingDetailsElements } from './js/dom/booking-details-elements.js'; export { studentBookingElements } from './js/dom/student-booking-elements.js';`);
const sharedKeys = ['bookingDetailsDialog', 'bookingDetailsTitle', 'bookingDetailsBody', 'closeBookingDetails', 'removeBookingDetails'];
for (const file of ['index.html', 'student/index.html', 'student/login/index.html', 'coach/index.html', 'coach/login/index.html', 'coach/profile.html', 'admin/index.html', 'admin/login/index.html']) {
  const dom = new JSDOM(html(file), { url: `https://booking.test/${file}`, runScripts: 'outside-only' });
  try {
    const w = dom.window, d = w.document, before = d.documentElement.outerHTML;
    w.eval(mapBundle.outputFiles[0].text);
    const { bookingDetailsElements: details, studentBookingElements: form } = w.bookingTest;
    assert.deepEqual(Object.keys(details), sharedKeys);
    assert(!Object.keys(form).some(key => key in details), 'Details and student form owners must be disjoint.');
    for (const [key, node] of [...Object.entries(form), ...Object.entries(details)]) assert.equal(node, d.getElementById(key), `${file}: preserve original node/reference key ${key}`);
    for (const key of sharedKeys) assert.equal(Boolean(details[key]), ['student/index.html', 'coach/index.html'].includes(file));
    for (const [key, node] of Object.entries(form)) if (key !== 'formMessage') assert.equal(Boolean(node), file === 'student/index.html', `${file}: student-only ${key}`);
    assert.equal(d.documentElement.outerHTML, before, 'Selecting DOM owners cannot create hidden foreign-role DOM or change HTML.');
  } finally { dom.window.close(); }
}
for (const role of ['student', 'coach', 'admin']) {
  const roleExports = role === 'admin' ? '' : `export * from './js/ui/booking-details.js'; export * from './js/${role}/undo.js';`;
  const undoExport = role === 'coach' ? `export { undoCoachBookingChange } from './js/coach/bookings/undo.js';` : '';
  // Coach has no root undo module; only its owned booking undo is imported.
  const source = `export { ready } from './js/${role}-entry.js'; export { initialize${role[0].toUpperCase() + role.slice(1)}App as mount } from './js/${role}/app.js'; export * from './js/core/state.js'; ${role === 'coach' ? "export * from './js/ui/booking-details.js';" : roleExports} ${undoExport}`;
  const bundle = await compile(source);
  if (role !== 'student') assert(!Object.keys(bundle.metafile.inputs).some(file => file.endsWith('/student-booking-elements.js')), `${role} entry must never load the student booking-form map.`);
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error); });
  const dom = new JSDOM(html(`${role}/index.html`), { url: `https://booking.test/${role}/index.html?access=full`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  try {
    const w = dom.window, d = w.document, NativeDate = w.Date;
    w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2035-01-01T15:00:00Z'])); } static now() { return new NativeDate('2035-01-01T15:00:00Z').getTime(); } };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.confirm = () => assert.fail('Native confirm must not be used'); installStaticServiceTransport(w);
    w.eval(bundle.outputFiles[0].text); const api = w.bookingTest; const started = await api.ready; assert(started.ok, JSON.stringify({ role, started, errors: errors.map(String) }));
    if (role !== 'admin') {
      const slot = { id: 'details-owned', coachId: 'maya', date: '2035-01-08', start: '09:00', end: '09:30', location: 'Zoom', booked: true, lessonDuration: 30, lessonPrice: 60, lessonName: 'Original lesson', student: { name: '<external>', email: 'a@test.local', note: 'Keep note' }, future: { preserve: 1 } };
      api.fixture.installDraftSlots([slot]); assert(api.publishAvailabilityDraft().ok);
      const original = JSON.stringify(api.readScheduleState().slots.find(item => item.id === slot.id));
      api.openBookingDetails(slot.id);
      assert(d.getElementById('bookingDetailsDialog').open);
      assert(d.getElementById('bookingDetailsBody').textContent.includes('<external>'));
      assert.equal(d.querySelector('#bookingDetailsBody external'), null);
      assert.equal(api.getBookingDetailsSlotId(), slot.id);
      d.getElementById('closeBookingDetails').click(); assert(!d.getElementById('bookingDetailsDialog').open, role + ': close listener');
      api.openBookingDetails(slot.id); d.getElementById('removeBookingDetails').click();
      assert.match(answerConfirmDialog(d), /取消/, role + ': cancellation asks with the shared dialog'); await new Promise(resolve => setTimeout(resolve, 0));
      assert.equal(api.readScheduleState().slots.find(item => item.id === slot.id).status, 'Cancelled');
      assert(!d.getElementById('bookingDetailsDialog').open, 'Role-owned details remove listener must close after actual cancellation.');
      if (role === 'coach') api.undoCoachBookingChange(); else api.undoStudentBookingChange();
      assert.equal(JSON.stringify(api.readScheduleState().slots.find(item => item.id === slot.id)), original, 'Undo must preserve all original booking facts and unknown fields.');
      const first = api.mount(); first.destroy(); api.mount();
      api.openBookingDetails(slot.id); d.getElementById('closeBookingDetails').click(); assert(!d.getElementById('bookingDetailsDialog').open, role + ': close listener');
    }
    assert.equal(errors.length, 0, errors.map(String).join('\n'));
    api.mount().destroy();
  } finally { dom.window.close(); }
}
console.log('Booking DOM ownership PASS: all eight HTML maps preserve original node keys/HTML; actual three role entries mount; coach/admin exclude student-form map; student/coach details close/remove/undo/remount preserve booking facts.');
