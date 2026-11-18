import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const source = buildSync({ stdin: { resolveDir: process.cwd(), contents: `
export { ready } from './js/coach-entry.js';
export async function api() { return {
  service: await import('./js/coach/service-controller.js'),
  owner: await import('./js/core/state.js'),
  app: await import('./js/coach/app.js'),
}; }
` }, bundle: true, write: false, format: 'iife', globalName: 'identityTest' }).outputFiles[0].text;
const packet = body => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
async function create({ demo = false, status = 'active', profileName = 'Local Coach', accountName = 'Account Name', empty = false } = {}) {
  let revision = 1, requests = 0;
  const user = { id: 'real-account', coachId: 'local-coach', name: accountName, role: 'coach', status };
  const profile = { name: profileName, bio: '', photoUrl: '', rate: empty ? '' : 60, servedRinks: [], lessonOptions: empty ? [] : [{ id: 'l30', name: 'Private lesson', duration: 30, price: 60 }], teachingDisciplines: [], specialties: [], customSpecialties: [], selectedCustomSpecialties: [], travelsToOtherRinks: false, travelConditions: '' };
  const data = { schemaVersion: 1, coachProfiles: { [user.coachId]: profile }, slots: [], blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [], scheduling: { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [] } };
  const errors = [], vc = new VirtualConsole();
  vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
    url: 'https://identity.test/coach/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = class { observe() {} disconnect() {} };
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
      w.fetch = async (url, options = {}) => {
        requests++;
        assert.equal(options.method || 'GET', 'GET', 'Identity/render/refresh must not issue a mutation');
        if (demo) return { ok: false, status: 404, headers: new Headers({ 'content-type': 'text/html' }), text: async () => '<!doctype html><html><h1>Not found</h1></html>' };
        if (new URL(url).pathname === '/api/auth/session') return packet({ service: true, user, csrfToken: 'csrf' });
        if (new URL(url).pathname === '/api/bootstrap') return packet({ service: true, user, revision, data, capabilities: { timeZone: 'America/Phoenix' } });
        throw Error('Unexpected read ' + url);
      };
    },
  });
  dom.window.eval(source);
  const ready = await dom.window.identityTest.ready;
  assert.equal(ready.ok, true);
  const api = await dom.window.identityTest.api();
  return { dom, api, errors, name: () => dom.window.document.querySelector('.profile-identity-copy strong'),
    rename(value) { profile.name = value; revision++; }, requests: () => requests };
}
{
  const page = await create();
  try {
    assert.equal(page.name().textContent, 'Local Coach', 'Actual profile overrides the HTML demo placeholder and account fallback');
    const d = page.dom.window.document, w = page.dom.window;
    const bio = d.getElementById('coachBio');
    bio.value = 'Later unsaved bio'; bio.dispatchEvent(new w.Event('input', { bubbles: true })); bio.focus();
    const renamed = 'New <img src=x onerror=alert(1)> Coach';
    page.rename(renamed);
    const receipt = await page.api.service.refreshCoachService();
    assert.equal(receipt.ok, true);
    assert.equal(page.name().textContent, renamed, 'Admin rename is projected on explicit refresh even with a dirty form');
    assert.equal(page.name().querySelector('img'), null, 'External name is text, never HTML');
    assert.equal(bio.value, 'Later unsaved bio'); assert.equal(d.activeElement, bio);
    assert.equal(page.api.owner.readProfileState('local-coach').dirty, true);
    assert.equal(page.api.owner.readProfileState('local-coach').saved.name, renamed);
    assert.deepEqual(page.errors, []);
  } finally { page.api.app.initializeCoachApp().destroy(); page.dom.window.close(); }
}
for (const status of ['pending', 'active']) {
  const page = await create({ status, empty: true, profileName: status === 'pending' ? 'Pending Applicant' : '', accountName: 'New Coach Account' });
  try {
    assert.equal(page.name().textContent, status === 'pending' ? 'Pending Applicant' : 'New Coach Account');
    assert.equal(page.name().textContent.includes('Maya'), false);
    assert.equal(page.dom.window.document.querySelectorAll('.lesson-option-row').length, 0);
    if (status === 'pending') assert.equal(page.dom.window.document.querySelector('[data-coach-panel="bookingsPanel"]').disabled, true);
    assert.deepEqual(page.errors, []);
  } finally { page.api.app.initializeCoachApp().destroy(); page.dom.window.close(); }
}
{
  const page = await create({ demo: true });
  try { assert.equal(page.name().textContent, 'Maya Chen', 'Static demo keeps its saved identity'); assert.deepEqual(page.errors, []); }
  finally { page.api.app.initializeCoachApp().destroy(); page.dom.window.close(); }
}
console.log('Coach identity PASS: actual entry/client/owner profile projection, session fallback, pending/new empty account, safe admin rename after refresh with dirty input/focus preserved, GET-only reads and unchanged Maya demo. Mock transport/jsdom, no browser/HTTP claim.');
