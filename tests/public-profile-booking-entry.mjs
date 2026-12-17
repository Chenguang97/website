import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';

// R-005: the public coach profile offers one booking action in the page (the
// lesson card), and the header carries only the login / enter-booking entry.
const bundle = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { ready } from './js/public-profile.js';
    export { productClient } from './js/service/runtime.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'entryProbe',
})).outputFiles[0].text;
const source = fs.readFileSync('coach/profile.html', 'utf8');
const html = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const bookingPath = '/website/student/index.html';

function bookingLinks(d) {
  // The noscript fallback is only shown without JavaScript, so it is not an extra in-page button.
  return [...d.querySelectorAll('a[href]')].filter(link => !link.closest('noscript')).filter(link => {
    const url = new URL(link.href);
    return url.pathname === bookingPath && url.searchParams.get('view') === 'public';
  });
}
function headerLinks(d) {
  return [...d.querySelectorAll('.site-header nav a')].map(link => ({ text: link.textContent.trim(), url: new URL(link.href) }));
}

async function load(search, session = null) {
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const page = new JSDOM(html, { url: `https://public.test/website/coach/profile.html${search}`, runScripts: 'outside-only', virtualConsole });
  const w = page.window;
  const values = new Map();
  Object.defineProperty(w, 'localStorage', { value: {
    getItem: name => values.get(name) ?? null,
    setItem: (name, value) => values.set(name, value),
    removeItem: name => values.delete(name),
  } });
  if (session) {
    w.fetch = async url => ({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(new URL(url).pathname === '/api/auth/session'
      ? { service: true, user: session, csrfToken: 'csrf' }
      : { service: true, profile: { coachId: 'service-coach', id: 'service-coach', name: 'Service Coach', lessonOptions: [], servedRinks: [] } }) });
  } else installStaticServiceTransport(w);
  w.eval(bundle);
  await w.entryProbe.ready;
  return { page, w, d: w.document, errors };
}

{
  // Static markup: no standalone header booking link, arrows point forward, noscript fallback intact.
  const staticDoc = new JSDOM(source, { url: 'https://public.test/website/coach/profile.html' }).window.document;
  assert.equal(staticDoc.getElementById('navBookCoach'), null, 'Header must not carry a separate booking link');
  assert.equal(staticDoc.querySelectorAll('.site-header nav a').length, 1);
  assert.doesNotMatch(staticDoc.getElementById('bookCoach').textContent, /↗/, 'Same-window navigation must not use a new-window arrow');
  assert.match(staticDoc.getElementById('bookCoach').textContent, /查看可预约时间\s*→/);
  const fallback = new JSDOM(source.match(/<noscript>([\s\S]*?)<\/noscript>/)[1], { url: 'https://public.test/website/coach/profile.html' }).window.document.querySelector('a');
  assert.equal(new URL(fallback.href).pathname, bookingPath, 'Noscript fallback still reaches the booking page');
  assert.equal(new URL(fallback.href).searchParams.get('view'), 'public');
}

{
  // Logged out (local/static): header shows only 学生登录; one booking link in the page.
  const { page, d, errors } = await load('?coach=maya');
  try {
    const header = headerLinks(d);
    assert.deepEqual(header.map(link => link.text), ['学生登录']);
    assert.equal(header[0].url.pathname, '/website/student/login/index.html');
    assert.equal(header[0].url.searchParams.get('coach'), 'maya');
    const links = bookingLinks(d);
    assert.deepEqual(links.map(link => link.id), ['bookCoach'], 'Only the lesson-card button books');
    const url = new URL(links[0].href);
    assert.equal(url.searchParams.get('coach'), 'maya');
    assert.equal(url.searchParams.has('access'), false);
    assert.deepEqual(errors, []);
  } finally { page.window.close(); }
}

{
  // Local full access: header shows only 进入预约, pointing at the same booking URL as the card.
  const { page, d, errors } = await load('?coach=maya&access=full');
  try {
    const header = headerLinks(d);
    assert.deepEqual(header.map(link => link.text), ['进入预约']);
    const card = new URL(d.getElementById('bookCoach').href);
    assert.equal(card.searchParams.get('coach'), 'maya');
    assert.equal(card.searchParams.get('access'), 'full');
    assert.equal(header[0].url.href, card.href);
    assert.deepEqual(bookingLinks(d).map(link => link.id).sort(), ['bookCoach', 'profileLogin']);
    assert.deepEqual(errors, []);
  } finally { page.window.close(); }
}

{
  // Service mode with an active student: 进入预约 only, no local access parameter.
  const { page, w, d, errors } = await load('?coach=service-coach', { id: 'student-1', role: 'student', status: 'active' });
  try {
    const header = headerLinks(d);
    assert.deepEqual(header.map(link => link.text), ['进入预约']);
    const card = new URL(d.getElementById('bookCoach').href);
    assert.equal(card.searchParams.get('coach'), 'service-coach');
    assert.equal(card.searchParams.has('access'), false);
    assert.equal(header[0].url.href, card.href);
    assert.deepEqual(errors, []);
  } finally { w.entryProbe.productClient.destroy(); page.window.close(); }
}

console.log('Public profile booking entry PASS: single in-page booking button, header login/enter-booking only, forward arrow, coach/access URL and noscript fallback preserved.');
