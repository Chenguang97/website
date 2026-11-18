import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { applyServiceBookingContext, bookingContext } from '../js/service/navigation.js';
import { applyPublicProfileBookingContext } from '../js/profile-booking-context.js';

for (const href of ['https://booking.test/student/index.html?coach=real_coach-42', 'https://booking.test/website/student/index.html?coach=real_coach-42', 'file:///site/student/index.html?coach=real_coach-42']) {
  const dom = new JSDOM('<a id="login" href="login/index.html?next=keep#form">Login</a><a id="external" href="https://external.test/student/login/index.html">External</a><a id="other" href="../coach/index.html">Coach</a>', { url: href });
  const { document, location } = dom.window;
  const events = [], page = {
    activateStudentPanel(...args) { events.push(['panel', ...args]); },
    selectCoach(id) { events.push(['coach', id]); },
    refreshCalendar() { events.push(['refresh']); },
    get renderStudentSlots() { throw Error('Obsolete render alias must never be read.'); },
  };
  applyServiceBookingContext(bookingContext(location.search), { 'real_coach-42': {} }, page, document, location);
  assert.deepEqual(events, [['panel', 'studentBookPanel', false], ['coach', 'real_coach-42'], ['refresh']], 'Context must select the real service ID before exactly one explicit refresh.');
  const login = new URL(document.querySelector('#login').href);
  assert.equal(login.searchParams.get('coach'), 'real_coach-42'); assert.equal(login.searchParams.get('next'), 'keep'); assert.equal(login.hash, '#form');
  assert.equal(document.querySelector('#external').getAttribute('href'), 'https://external.test/student/login/index.html');
  assert.equal(document.querySelector('#other').getAttribute('href'), '../coach/index.html');
  events.length = 0;
  applyServiceBookingContext('not-in-catalogue', {}, page, document, location);
  assert.deepEqual(events, [], 'Unknown profile may preserve the login context but must not select/refresh.');
  assert.equal(new URL(document.querySelector('#login').href).searchParams.get('coach'), 'not-in-catalogue');
  let legacyCalls = 0;
  assert.throws(() => applyServiceBookingContext('real_coach-42', { 'real_coach-42': {} }, { activateStudentPanel() {}, selectCoach() {}, renderStudentSlots() { legacyCalls++; } }, document, location), TypeError, 'Old-alias-only callers are no longer supported.');
  assert.equal(legacyCalls, 0);
  dom.window.close();
}

// The local/public context consumes the same contract; login-page handling is
// independently scoped and never needs a placeholder form on student home.
for (const file of ['student/index.html', 'student/login/index.html']) {
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'), { url: `https://booking.test/${file}?coach=alex` });
  globalThis.document = dom.window.document; globalThis.location = dom.window.location;
  try {
    const events = [];
    applyPublicProfileBookingContext({ activateStudentPanel(...args) { events.push(['panel', ...args]); }, selectCoach(id) { events.push(['coach', id]); }, refreshCalendar() { events.push(['refresh']); }, get renderStudentSlots() { throw Error('Local context must not read the old alias.'); } });
    if (file === 'student/index.html') {
      assert.deepEqual(events, [['panel', 'studentBookPanel', false], ['coach', 'alex'], ['refresh']]);
      assert.equal(document.querySelector('#studentSignupForm'), null);
      const login = new URL(document.querySelector('#studentLoginPrompt').href);
      assert.equal(login.pathname, '/student/login/index.html'); assert.equal(login.searchParams.get('coach'), 'alex'); assert.equal(login.searchParams.has('access'), false);
    } else {
      assert.deepEqual(events, []);
      const form = document.querySelector('form#studentSignupForm[data-auth-form]');
      assert(form); assert.equal(form.method, 'post'); assert.equal(form.getAttribute('action'), '/api/auth/login');
      for (const selector of ['input[name="email"][type="email"][required]', 'input[name="password"][type="password"][required][autocomplete="current-password"]', 'input[name="remember"][type="checkbox"]', '[data-auth-register]', 'button[type="submit"][data-auth-submit]']) assert(form.querySelector(selector), selector);
      assert.equal(form.querySelector('input[name="coach"][type="hidden"]').value, 'alex');
      assert(document.querySelector('script[type="module"][src="../../js/student-login-entry.js"]'));
      assert.equal(new URL(document.querySelector('[data-demo-only]').href).searchParams.get('access'), 'full', 'The explicit local demo path remains available.');
    }
  } finally { delete globalThis.document; delete globalThis.location; dom.window.close(); }
}
console.log('Student context contract PASS: service real IDs/root/prefix/file URLs, exactly ordered refreshCalendar, old alias rejected, public context/login propagation, real auth form and explicit demo preserved; home placeholder absent.');
