import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

const bundle = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/public-profile.js';
    export { initializePublicProfile } from './js/service/public-profile-page.js';
    export { productClient } from './js/service/runtime.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'publicProbe',
})).outputFiles[0].text;
const html = fs.readFileSync('coach/profile.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const key = 'ice-skating-coach-profiles-v2';
const profile = {
  coachId: 'maya', name: 'Maya Chen', rate: 120, bio: '<b>Safe text</b>',
  servedRinks: ['Actual rink'], photoUrl: 'https://images.test/photo.png',
  teachingDisciplines: [], specialties: [], selectedCustomSpecialties: [],
  lessonOptions: [{ id: 'actual', name: 'Actual lesson', duration: 30, price: 77 }],
  future: { preserved: true },
};
function setup(mode, coachId) {
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const page = new JSDOM(html, { url: `https://public.test/website/coach/profile.html?coach=${coachId}`, runScripts: 'outside-only', virtualConsole });
  const w = page.window, d = w.document, values = new Map([[key, JSON.stringify({ maya: profile })]]);
  const trace = [], listeners = new Map(), retired = [];
  Object.defineProperty(w, 'localStorage', { value: {
    getItem(name) { trace.push(['read', name]); if (mode === 'service') throw Error('Service must not read local profiles'); return values.get(name) ?? null; },
    setItem(name, value) { trace.push(['write', name]); if (mode === 'service') throw Error('Service must not write local profiles'); values.set(name, value); },
    removeItem() { throw Error('Profile initialization must not remove data'); },
  } });
  const photo = d.getElementById('coachPhoto'), add = photo.addEventListener.bind(photo), remove = photo.removeEventListener.bind(photo);
  photo.addEventListener = (type, handler, options) => { listeners.set(handler, type); add(type, handler, options); };
  photo.removeEventListener = (type, handler, options) => { listeners.delete(handler); retired.push(handler); remove(type, handler, options); };
  if (mode === 'service') {
    w.fetch = async url => ({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(new URL(url).pathname === '/api/auth/session'
      ? { service: true, user: null, csrfToken: null }
      : { service: true, profile: { ...profile, coachId, id: coachId, name: 'Actual Service Coach' } }) });
  } else installStaticServiceTransport(w);
  return { page, w, d, trace, values, listeners, retired, errors, photo };
}
for (const mode of ['local', 'service']) {
  const ctx = setup(mode, mode === 'service' ? 'service-coach' : 'maya');
  const { page, w, d, trace, values, listeners, retired, photo, errors } = ctx;
  try {
    w.eval(bundle);
    const receipt = await w.publicProbe.ready;
    assert.equal(receipt.ok, true);
    const owner = w.publicProbe.initializePublicProfile();
    const beforeIO = JSON.stringify(trace);
    assert.equal(w.publicProbe.initializePublicProfile(), owner, 'Repeated mount reuses the same initialization and photo resources');
    assert.equal(listeners.size, 2);
    const visible = () => ['coachName', 'coachSpecialties', 'coachRinks', 'publicLessons', 'dataNote', 'coachBio'].map(id => d.getElementById(id).outerHTML);
    const beforeDOM = visible();
    owner.render(); owner.render();
    assert.deepEqual(visible(), beforeDOM, 'Repainting replaces collections without duplicates');
    assert.equal(JSON.stringify(trace), beforeIO, 'Repainting and repeated mount do not repeat bootstrap reads/migration writes');
    assert.equal(listeners.size, 2, 'Paint does not rebind load/error');
    assert.equal(d.querySelectorAll('#publicLessons > li').length, 1);
    assert.equal(d.getElementById('coachBio').textContent, profile.bio);
    assert.equal(d.querySelector('#coachBio b'), null, 'External biography remains safe text');
    const booking = new URL(d.getElementById('bookCoach').href);
    assert.equal(booking.pathname, '/website/student/index.html');
    assert.equal(booking.searchParams.get('view'), 'public');
    if (mode === 'service') {
      assert.deepEqual(trace, []);
      assert.equal(d.getElementById('coachName').textContent, 'Actual Service Coach');
      assert.equal(booking.searchParams.get('coach'), 'service-coach');
    } else {
      assert.equal(trace.filter(([kind]) => kind === 'write').length, 1, 'Real legacy profile migration still writes exactly once');
      assert(trace.every(([, name]) => name === key), 'Profile-only startup must not initialize schedules/requests');
      assert.deepEqual(JSON.parse(values.get(key)).maya.future, { preserved: true });
    }
    photo.dispatchEvent(new w.Event('load'));
    assert.equal(photo.hidden, false);
    assert.equal(d.getElementById('portraitFallback').hidden, true);
    photo.dispatchEvent(new w.Event('error'));
    assert.equal(photo.hidden, true);
    if (mode === 'service') w.dispatchEvent(new w.PageTransitionEvent('pagehide', { persisted: true }));
    else owner.destroy();
    assert.equal(listeners.size, 0, 'Startup retirement owns and releases the photo listeners');
    const after = d.body.innerHTML;
    for (const handler of retired) handler(new w.Event('queued'));
    owner.render();
    assert.equal(d.body.innerHTML, after, 'Retired photo callbacks and repaint cannot affect DOM');
    if (mode === 'local') {
      const next = w.publicProbe.initializePublicProfile();
      assert.notEqual(next, owner);
      assert.equal(listeners.size, 2);
      assert.equal(d.querySelectorAll('#publicLessons > li').length, 1);
      assert.equal(trace.filter(([kind]) => kind === 'write').length, 1, 'Rebuild does not repeat an already-persisted migration');
      next.destroy();
    }
    assert.deepEqual(errors, []);
  } finally { w.publicProbe?.productClient.destroy(); page.window.close(); }
}
{
  const { page, w, d } = setup('local', 'missing-coach');
  try {
    w.eval(bundle); await w.publicProbe.ready;
    assert.equal(d.getElementById('profileError').hidden, false);
    assert.match(d.getElementById('profileError').textContent, /未找到这位教练/);
    assert.equal(d.getElementById('profileLayout').hidden, true);
    w.publicProbe.initializePublicProfile().destroy();
  } finally { page.window.close(); }
}
console.log('Public profile cleanup PASS: real entry migration once, service zero local IO, safe/idempotent repaint, photo resource ownership and stale callback rejection, destroy/rebuild and missing-coach display.');
