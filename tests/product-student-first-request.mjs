import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now, date } from './product-domain-support/fixture.mjs';

// Fresh real student entry + C operations + B command handlers. Fetch is an
// injected in-process transport; this is not HTTP/cookie/headless evidence.
const bundled = (await build({ stdin: { contents: `import { ready } from './js/student-entry.js'; export const boot = ready.then(async started => ({ started, ...await import('./js/student/app.js'), ...await import('./js/student/remote-actions.js') }));`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'studentTest' })).outputFiles[0].text;
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const response = (status, data) => ({ status, ok: status >= 200 && status < 300, headers: { get: name => name === 'content-type' ? 'application/json' : name === 'x-product-service' ? '1' : null }, text: async () => JSON.stringify(data) });
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
async function waitFor(predicate, message) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await tick(); }
  assert.fail(message);
}
async function fresh({ fixture = setup(), outcomes = [] } = {}) {
  const { service, store } = fixture, actor = store.findUserById('s1');
  const posts = [], gates = [], errors = [];
  const fetch = async (url, options = {}) => {
    const endpoint = new URL(url).pathname;
    if (endpoint === '/api/auth/session') return response(200, { service: true, user: { id: actor.id, name: actor.name, email: actor.email, role: actor.role, status: actor.status }, csrfToken: 'test-csrf' });
    if (endpoint === '/api/bootstrap') return response(200, service.bootstrap(actor, now));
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
  const dom = new JSDOM(html, { url: 'https://student.test/student/index.html', runScripts: 'outside-only', virtualConsole: vc });
  const w = dom.window, doc = w.document, NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now.toISOString()])); } static now() { return now.getTime(); } };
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
    api.initializeStudentApp().destroy();
    assert.equal(errors.length, 0, errors.map(String).join('\n')); w.close();
  }
  return { fixture, store, posts, api, $, fill, submit, release() { assert(gates.length); gates.shift()(); }, close };
}
const requests = page => page.store.readWorkspace().data.bookingRequests;
const unaffected = page => JSON.stringify({ slots: page.store.readWorkspace().data.slots, scheduling: page.store.readWorkspace().data.scheduling });
function assertSingleFact(request, price) {
  assert.equal(request.studentUserId, 's1');
  assert.equal(request.proposal.price, price);
  assert.equal(request.proposal.version, 1);
  assert.deepEqual(request.acceptedBy, ['student']);
  assert.equal(request.waitingFor, 'coach');
}

// First ever action in a new authenticated document, then first action after a
// genuine document reload with existing backend records but no in-memory receipt.
const fixture = setup();
for (const label of ['fresh login', 'fresh document reload']) {
  const page = await fresh({ fixture, outcomes: ['hold'] });
  const count = requests(page).length, before = unaffected(page);
  page.fill(); page.submit();
  assert.equal(page.posts.length, 1, `${label}: first single request must send POST, not skip undefined ids.`);
  assert.equal(page.posts[0].command.type, 'create-request');
  assert(page.$('#studentRequestDialog').open, 'Do not close or imply success while the POST is unresolved.');
  assert.equal(requests(page).length, count);
  page.submit(); assert.equal(page.posts.length, 1, 'Busy double-submit must not issue a duplicate.');
  page.release();
  await waitFor(() => !page.api.studentCommands.read().busy && !page.$('#studentRequestDialog').open, `${label}: confirmation must finish the actual submission.`);
  assert.equal(requests(page).length, count + 1);
  assertSingleFact(requests(page).at(-1), 77.35);
  assert.equal(unaffected(page), before, 'Creating negotiation must not move/reprice bookings or install holds.');
  page.close();
}
{
  const page = await fresh({ outcomes: ['hold', 'hold'] }), before = unaffected(page);
  page.fill(true); page.submit();
  assert.equal(page.posts.length, 1, 'First batch with confirmed=null must send its first party.');
  assert(page.$('#studentRequestDialog').open);
  page.release(); await waitFor(() => page.posts.length === 2, 'Batch must continue to the second actual party.');
  assert.equal(requests(page).length, 1);
  assert(page.$('#studentRequestDialog').open, 'One party succeeding is not completion of the whole batch.');
  page.release(); await waitFor(() => !page.api.studentCommands.read().busy && !page.$('#studentRequestDialog').open, 'Both party commits should finish.');
  assert.deepEqual(page.posts.map(post => post.command.payload.coachId), ['coach1', 'coach2']);
  assert.deepEqual(requests(page).map(request => request.proposal.price), [111.11, 222.22]);
  assert.equal(unaffected(page), before);
  page.close();
}
{
  const page = await fresh({ outcomes: ['409'] });
  page.fill(); page.submit(); await waitFor(() => !page.api.studentCommands.read().busy, 'First rejection must settle.');
  assert.equal(page.posts.length, 1);
  assert.equal(requests(page).length, 0);
  assert(page.$('#studentRequestDialog').open, 'A rejected first command must not close the form or claim success.');
  assert.equal(page.$('#studentRequestPrice').value, '77.35');
  assert.equal(page.api.studentCommands.read().confirmed, null);
  assert.equal(page.$('#studentBatchResults').textContent.includes('商议已保存'), false);
  const failedId = page.posts[0].command.id;
  await page.api.studentCommands.refresh(); assert.equal(page.posts.length, 1, '409 refresh must not replay automatically.');
  page.submit(); await waitFor(() => !page.api.studentCommands.read().busy && !page.$('#studentRequestDialog').open, 'Explicit submit after rejected first command must send.');
  assert.equal(page.posts.length, 2); assert.notEqual(page.posts[1].command.id, failedId);
  assert.equal(requests(page).length, 1); assertSingleFact(requests(page)[0], 77.35);
  page.close();
}
{
  const page = await fresh({ outcomes: [undefined, '409'] });
  page.fill(true); page.submit(); await waitFor(() => page.posts.length === 2 && !page.api.studentCommands.read().busy, 'Partial batch should stop at the real failed party.');
  assert.equal(requests(page).length, 1); assert(page.$('#studentRequestDialog').open);
  assert(page.$('#studentBatchResults').textContent.includes('未完成提交'));
  await page.api.studentCommands.refresh(); assert.equal(page.posts.length, 2);
  page.submit(); await waitFor(() => page.posts.length === 3 && !page.api.studentCommands.read().busy && !page.$('#studentRequestDialog').open, 'Continue must retry only the unsuccessful party.');
  assert.deepEqual(page.posts.map(post => post.command.payload.coachId), ['coach1', 'coach2', 'coach2']);
  assert.equal(requests(page).length, 2); assertSingleFact(requests(page)[0], 111.11); assertSingleFact(requests(page)[1], 222.22);
  page.close();
}
{
  const page = await fresh({ outcomes: ['lost'] });
  page.fill(true); page.submit(); await waitFor(() => !page.api.studentCommands.read().busy, 'Lost response must settle as uncertain.');
  assert.equal(page.posts.length, 1); assert.equal(requests(page).length, 1);
  assert.equal(page.api.studentCommands.read().confirmed, null);
  assert.equal(page.api.studentCommands.read().last.committed, 'unknown');
  assert(page.$('#studentRequestDialog').open);
  page.submit(); assert.equal(page.posts.length, 1, 'Unknown commit must not create a replacement operation.');
  await page.api.studentCommands.retry();
  assert.deepEqual(page.posts[1], page.posts[0], 'Ambiguous first party is retried with exact original body and Idempotency-Key.');
  assert.equal(requests(page).length, 1);
  page.submit(); await waitFor(() => page.posts.length === 3 && !page.api.studentCommands.read().busy && !page.$('#studentRequestDialog').open, 'Confirmed matching recorded id should skip only the replayed party.');
  assert.deepEqual(page.posts.map(post => post.command.payload.coachId), ['coach1', 'coach1', 'coach2']);
  assert.equal(requests(page).length, 2);
  page.close();
}
console.log('First student request PASS (real B/C + jsdom/injected transport): fresh login/reload single and batch with null confirmed, unresolved/rejected forms stay open, no dummy action or fake success, partial retry skips only actual success, unknown commit retains exact command/key, price/actor/version/no-holds preserved.');
