import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';

// Real role entry and demo selection through explicit initial static API absence.
// No manually mounted account controller, server, synthetic save or production globals.
const code = (await build({ stdin: { contents: `export {ready} from './js/student-entry.js'; export async function api(){return {...await import('./js/student/app.js'),context:(await import('./js/service/runtime.js')).readServiceContext()};}`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'staticAccountTest' })).outputFiles[0].text;
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
for (const transport of ['node-json404', 'ide-html404', 'file']) {
  const requests = [], errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, { url: transport === 'file' ? 'file:///website/student/index.html?access=full' : 'http://localhost:63342/website/student/index.html?access=full', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, doc = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.fetch = async (url, options = {}) => {
    requests.push({ url, method: options.method || 'GET' });
    assert.equal(new URL(url).pathname, '/api/auth/session');
    assert.equal(options.method || 'GET', 'GET');
    return { status: 404, ok: false, headers: { get: name => name === 'content-type' ? transport === 'node-json404' ? 'application/json' : 'text/html' : null }, text: async () => transport === 'node-json404' ? JSON.stringify({ error: '接口不存在。' }) : '<!doctype html><html><title>404 Not Found</title></html>' };
  };
  let api;
  try {
    w.eval(code); const receipt = await w.staticAccountTest.ready; assert(receipt.ok, JSON.stringify(receipt)); api = await w.staticAccountTest.api(); assert.equal(api.context.service, false);
    doc.querySelector('[data-student-panel="studentAccountPanel"]').click();
    const form = doc.getElementById('studentAccountForm'), phone = doc.getElementById('studentAccountPhone'), age = doc.getElementById('studentParticipantKind');
    const active = () => form.querySelector('[data-account-tab][aria-selected="true"]').dataset.accountTab;
    const choose = key => form.querySelector(`[data-account-tab="${key}"]`).click();
    const storage = transport === 'file' ? null : JSON.stringify(w.localStorage);
    phone.value = 'demo raw input'; phone.setSelectionRange(2, 5);
    choose('skating'); const selected = active();
    const submit = new w.Event('submit', { bubbles: true, cancelable: true }); form.dispatchEvent(submit);
    console.log(JSON.stringify({ transport, selected, prevented: submit.defaultPrevented, message: doc.getElementById('studentAccountMessage').textContent, requests: requests.length }));
    assert.equal(selected, 'skating', 'Actual static role entry must initialize internal account tabs.');
    assert(submit.defaultPrevented, 'Demo account submission must never perform the default POST/navigation.');
    assert.equal(doc.getElementById('studentAccountMessage').textContent, '本地演示不保存账户资料，请登录后保存。');
    assert(!doc.getElementById('studentAccountMessage').textContent.includes('已保存'));
    age.value = 'kids-teens'; choose('preferences'); choose('basic');
    assert.equal(phone.value, 'demo raw input'); assert.equal(phone.selectionEnd, 5); assert.equal(age.value, 'kids-teens');
    assert.equal(form.querySelectorAll('[data-account-section]:not([hidden])').length, 1);
    const first = api.initializeStudentApp(); first.destroy();
    const afterDestroy = active(); choose('preferences'); assert.equal(active(), afterDestroy, 'Destroyed account listener is inert.');
    const detachedSubmit = new w.Event('submit', { bubbles: true, cancelable: true }); form.dispatchEvent(detachedSubmit); assert(!detachedSubmit.defaultPrevented, 'Demo submit listener is removed on destroy.');
    api.initializeStudentApp(); first.destroy(); choose('preferences'); assert.equal(active(), 'preferences');
    assert.equal(phone.value, 'demo raw input'); assert.equal(age.value, 'kids-teens');
    assert.equal(form.querySelectorAll('.account-section-liquid').length, 1, 'Remount has only the shared motion owner.');
    const tab = form.querySelector('[data-account-tab="preferences"]'); tab.focus(); tab.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); assert.equal(active(), 'basic'); assert.equal(doc.activeElement.dataset.accountTab, 'basic');
    const remountedSubmit = new w.Event('submit', { bubbles: true, cancelable: true }); form.dispatchEvent(remountedSubmit); assert(remountedSubmit.defaultPrevented);
    if (transport !== 'file') assert.equal(JSON.stringify(w.localStorage), storage, 'Tab edits and fake-save prevention create no local account persistence.');
    assert.equal(requests.length, transport === 'file' ? 0 : 1); assert.equal(requests.filter(item => item.method !== 'GET').length, 0);
    assert.equal(doc.getElementById('studentAccountName').tagName, 'OUTPUT'); assert.equal(doc.getElementById('studentAccountEmail').tagName, 'OUTPUT');
    assert.deepEqual(errors, []);
  } finally { api?.initializeStudentApp().destroy(); w.close(); }
}
console.log('D-001 static account PASS: actual student entry with JSON404/HTML404/file absence, mounted tabs/raw drafts/keyboard, honest zero-save feedback, zero POST/storage and cleanup/remount. jsdom only, no browser/TCP claim.');
