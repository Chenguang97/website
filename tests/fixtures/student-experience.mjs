import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from './owner-build.mjs';
import { replaceFixtureSource } from './source-transform.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now, date } from '../product-domain-support/fixture.mjs';

// Fresh real student entry + C operations + B command handlers. Fetch is an
// injected in-process transport; this is not HTTP/cookie/headless evidence.
const bundled = (await build({ stdin: { contents: `import { ready } from './js/student-entry.js'; export const boot = ready.then(async started => ({ started, ...await import('./js/student/app.js'), ...await import('./js/student/remote-actions.js'), ...await import('./js/core/state.js'), ...await import('./js/student/history-state.js'), ...await import('./js/student/view-state.js'), ...await import('./js/student/history-query.js'), ...await import('./js/student/history-render.js'), ...await import('./js/student/render.js'), ...await import('./js/student/filter-controls.js') }));`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'studentTest', plugins: [{ name: 'student-experience-test-ports', setup(api) {
  api.onLoad({ filter: /[/\\]service[/\\]operations\.js$/ }, args => ({ contents: replaceFixtureSource(fs.readFileSync(args.path, 'utf8'), 'loadOwner = () => import("../core/state.js")', 'loadOwner = () => import("../core/state.js").then(owner => ({ ...owner, receiveServiceProjection(packet) { return window.rejectOwnerApplication ? { ok: false, reason: "test-owner-refusal" } : owner.receiveServiceProjection(packet); } }))', 'service owner refusal port'), loader: 'js' }));
  api.onLoad({ filter: /[/\\]student[/\\]service-app\.js$/ }, args => {
    const source = fs.readFileSync(args.path, 'utf8');
    const declaration = 'export function mountStudentService(';
    return { contents: replaceFixtureSource(source, declaration, 'function mountStudentServiceActual(', 'student service mount') + `
export function mountStudentService(...args) {
  const controller = mountStudentServiceActual(...args);
  const actualBeforeLogout = controller.beforeLogout?.bind(controller);
  controller.beforeLogout = (...values) => Object.prototype.hasOwnProperty.call(window, 'testLogoutResult') ? window.testLogoutResult : actualBeforeLogout?.(...values) ?? true;
  return controller;
}`, loader: 'js' };
  });
  api.onLoad({ filter: /[/\\]student[/\\]service-data\.js$/ }, args => ({ contents: replaceFixtureSource(fs.readFileSync(args.path, 'utf8'), 'export const studentProjection = () => readConfirmedServiceProjection();', `export const studentProjection = () => { const packet = readConfirmedServiceProjection(); return Object.prototype.hasOwnProperty.call(window, 'experienceProjectionActor') ? { ...packet, actorId: window.experienceProjectionActor } : packet; };`, 'student projection actor port'), loader: 'js' }));
  api.onLoad({ filter: /[/\\]student[/\\]workflows\.js$/ }, args => {
    const source = fs.readFileSync(args.path, 'utf8');
    const declaration = 'export function mountStudentWorkflows(';
    return { contents: replaceFixtureSource(source, declaration, 'function mountStudentWorkflowsActual(', 'student workflow inspection port') + `
export function mountStudentWorkflows(...args) {
  const controller = mountStudentWorkflowsActual(...args);
  window.experienceWorkflowPort = controller;
  return controller;
}`, loader: 'js' };
  });
} }] })).outputFiles[0].text;
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const response = (status, data) => ({ status, ok: status >= 200 && status < 300, headers: { get: name => name === 'content-type' ? 'application/json' : name === 'x-product-service' ? '1' : null }, text: async () => JSON.stringify(data) });
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
async function waitFor(predicate, message) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await tick(); }
  assert.fail(message);
}
export async function freshStudentExperience({ fixture = setup(), outcomes = [] } = {}) {
  const { service, store } = fixture, actor = store.findUserById('s1');
  const posts = [], gates = [], errors = [];
  const fetch = async (url, options = {}) => {
    const endpoint = new URL(url).pathname;
    if (endpoint === '/api/auth/session') return response(200, { service: true, user: { id: actor.id, name: actor.name, email: actor.email, role: actor.role, status: actor.status }, csrfToken: 'test-csrf' });
    if (endpoint === '/api/bootstrap') return response(200, service.bootstrap(actor, now));
    if (endpoint === '/api/availability') return response(200, service.availability(actor, Object.fromEntries(new URL(url).searchParams), now));
    if (endpoint !== '/api/commands') throw Error(`Unexpected transport ${endpoint}`);
    const command = JSON.parse(options.body), outcome = outcomes[posts.length];
    posts.push({ command, key: options.headers['Idempotency-Key'] });
    if (outcome === 'hold') await new Promise(resolve => gates.push(resolve));
    if (outcome === '409') return response(409, { ok: false, code: 'revision-conflict', message: '请同步后检查保留的草稿。' });
    let result;
    try { result = service.execute(actor, command, now); }
    catch (error) { return response(error.status || 422, { ok: false, code: error.code, message: error.message }); }
    if (outcome === 'lost') throw Error('Transport lost after the real domain transaction committed.');
    return response(200, result);
  };
  const vc = new VirtualConsole(); vc.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error); });
  const dom = new JSDOM(html, { url: 'https://student.test/student/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, doc = w.document, NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now.toISOString()])); } static now() { return now.getTime(); } };
  let frameTime = 0, frameId = 0, reduced = false;
  const frames = new Map(), media = [];
  w.performance.now = () => frameTime;
  w.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  w.cancelAnimationFrame = id => frames.delete(id);
  w.matchMedia = query => { const listeners = new Set(); const item = { query, get matches() { return query.includes('reduced-motion') && reduced; }, addEventListener(_type, cb) { listeners.add(cb); }, removeEventListener(_type, cb) { listeners.delete(cb); }, listeners }; media.push(item); return item; };
  const rect = w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.classList.contains('student-page-tabs')) return { left: 0, top: 0, width: 340, height: 52, right: 340, bottom: 52 };
    if (this.classList.contains('student-page-tab')) { const index = [...this.parentElement.querySelectorAll('.student-page-tab')].indexOf(this); return { left: 6 + index * 110, top: 6, width: 108, height: 40, right: 114 + index * 110, bottom: 46 }; }
    return rect.call(this);
  };
  w.fetch = fetch; w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.eval(bundled); const api = await w.studentTest.boot;
  assert(api.started.ok, JSON.stringify(api.started));
  assert.equal(posts.length, 0, 'Entry/bootstrap must not create a dummy business operation.');
  assert.equal(api.studentCommands.read().confirmed, null, 'Fresh document must have no prior confirmed command.');
  assert.equal(api.studentCommands.read().blocked, false);
  const $ = selector => { const node = doc.querySelector(selector); assert(node, selector); return node; };
  function fill(batch = false) {
    if (batch) {
      for (const option of $('#multiCoachRequestTargets').options) option.selected = true;
      $('[data-action="send-multi-coach-request"]').click();
    } else {
      $('[data-student-panel="studentBookingsPanel"]').click();
      $('[data-action="new-student-request"]').click();
      if (!$('#studentRequestCoach').value) {
        assert($('#studentRequestCoach').required && $('#studentRequestCoach').validity.valueMissing, 'Unfiltered request starts with the approved empty required target');
        $('#studentRequestCoach').value = 'coach1'; $('#studentRequestCoach').dispatchEvent(new w.Event('change', { bubbles: true }));
      }
    }
    $('#studentRequestDate').value = date;
    $('#studentRequestStart').value = '12:00'; $('#studentRequestEnd').value = '12:30';
    $('#studentRequestMessage').value = 'First action, no prerequisite save/book/undo.';
    if (batch) for (const [index, group] of [...doc.querySelectorAll('[data-batch-coach]')].entries()) group.querySelector('[data-batch-field="price"]').value = index ? '222.22' : '111.11';
    else $('#studentRequestPrice').value = '77.35';
    assert($('#studentRequestDialog').open);
    assert($('#studentRequestForm').checkValidity(), 'First-action regression requires a complete valid form.');
  }
  function submit() { $('#studentRequestForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); }
  function close() {
    try {
      api.initializeStudentApp().destroy();
      assert.equal(errors.length, 0, errors.map(String).join('\n'));
    } finally { w.close(); }
  }
  return { fixture, store, posts, api, $, w, doc, frames, media,
    flush(count = 1) { for (let i = 0; i < count; i++) { frameTime += 16; const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(frameTime)); } },
    reduced(value) { reduced = value; media.forEach(item => item.listeners.forEach(listener => listener({ matches: item.matches }))); },
    fill, submit, release() { assert(gates.length); gates.shift()(); }, close };
}

export { waitFor, now, date, setup };
