import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';
const user = { id: 'student-real', name: 'Student', email: 'student@example.test', role: 'student', coachId: null, status: 'active' };
const json = (w, body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
async function page(role, mode = 'service', href = null) {
  const bundle = buildSync({ stdin: { contents: `export {initializeAuthPage} from './js/service/auth-page.js'; export {createProductClient} from './js/service/client.js';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'authTest' }).outputFiles[0].text;
  const dom = new JSDOM(readFileSync(`${role}/login/index.html`, 'utf8'), { url: href || `https://auth.test/${role}/login/index.html?coach=coach-new&next=%2F%2Fevil.test`, runScripts: 'outside-only' });
  const w = dom.window; w.eval(bundle); let sessionUser = null, fail = true; const requests = [], navigation = [];
  const client = w.authTest.createProductClient({ origin: w.location.origin, staticFile: w.location.protocol === "file:", fetchImpl: async (url, options) => {
    requests.push({ url, options }); const path = new URL(url).pathname;
    if (mode === 'network') throw Error('offline');
    if (mode === 'demo') return json(w, { error: '接口不存在。' }, 404);
    if (path === '/api/auth/session') return json(w, { service: true, user: sessionUser, csrfToken: sessionUser ? 'csrf' : null });
    if (path === '/api/auth/logout') { sessionUser = null; return json(w, { service: true, user: null, csrfToken: null }); }
    if (fail) return json(w, { ok: false, code: 'invalid-credentials', message: '邮箱或密码不正确。' }, 401);
    const body = JSON.parse(options.body);
    sessionUser = { ...user, role: role === 'admin' ? 'admin' : role, status: path === '/api/auth/register' && role === 'coach' ? 'pending' : 'active', coachId: role === 'coach' ? 'coach-new' : null, name: body.name || user.name };
    return json(w, { service: true, user: sessionUser, csrfToken: 'csrf' });
  } });
  const controller = w.authTest.initializeAuthPage({ role, documentRoot: w.document, locationRoot: w.location, client, navigate: path => navigation.push(path) });
  await controller.ready; return { dom, w, client, controller, requests, navigation, setFail: value => { fail = value; } };
}
for (const role of ['student', 'coach', 'admin']) {
  const p = await page(role); const { w, controller, requests, navigation, client } = p, d = w.document;
  try {
    const form = d.querySelector('form[data-auth-form]'), submit = d.querySelector('[data-auth-submit]');
    assert.equal(form.method, 'post'); assert.equal(submit.type, 'submit'); assert.equal(submit.disabled, false);
    assert.strictEqual(w.authTest.initializeAuthPage({ role, documentRoot: d, locationRoot: w.location, client }), controller);
    const email = form.elements.namedItem('email'), password = form.elements.namedItem('password');
    email.value = user.email; password.value = 'actual-long-password'; form.elements.namedItem('remember').checked = true;
    const visibility = d.querySelector('[data-auth-visibility]'); visibility.click(); assert.equal(password.type, 'text'); visibility.click(); assert.equal(password.type, 'password');
    const beforeRecovery = requests.length; d.querySelector('[data-auth-recovery]').click(); assert.match(d.querySelector('[data-auth-message]').textContent, /未发送任何邮件/); assert.equal(requests.length, beforeRecovery);
    form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); assert.equal(submit.disabled, true);
    await new Promise(resolve => w.setTimeout(resolve, 0)); assert.equal(submit.disabled, false); assert.match(d.querySelector('[data-auth-message]').textContent, /邮箱或密码/); assert.equal(navigation.length, 0);
    const sent = JSON.parse(requests.at(-1).options.body); assert.equal(sent.email, user.email); assert.equal(sent.password, 'actual-long-password'); assert.equal(sent.remember, true);
    p.setFail(false);
    const register = d.querySelector('[data-auth-register]');
    if (register) {
      register.click(); const name = form.elements.namedItem('name'); assert.equal(name.required, true); name.value = 'Actual account'; assert.equal(password.minLength, 12);
      // Registration states the length rule; a locally invalid field clears the earlier server error instead of leaving it on screen.
      assert.equal(password.placeholder, '至少 12 位');
      const emailField = form.elements.namedItem('email'), kept = emailField.value, sentBefore = requests.length; emailField.value = '';
      form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => w.setTimeout(resolve, 0));
      assert.equal(requests.length, sentBefore); assert.equal(d.querySelector('[data-auth-message]').textContent, ''); emailField.value = kept;
    }
    form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => w.setTimeout(resolve, 0));
    assert.equal(password.value, '');
    if (role === 'coach') { assert.equal(navigation.length, 0); assert.match(d.querySelector('[data-auth-message]').textContent, /等待管理员审核/); assert.equal(client.readSession().user.status, 'pending'); }
    else assert.equal(navigation.at(-1), role === 'student' ? '/student/index.html?coach=coach-new' : '/admin/index.html');
    assert.equal(d.querySelector('[data-auth-logout]').hidden, false); d.querySelector('[data-auth-logout]').click(); await new Promise(resolve => w.setTimeout(resolve, 0)); assert.equal(client.readSession().user, null); assert.equal(navigation.at(-1), `/${role}/login/index.html?coach=coach-new`, 'successful switch starts a fresh document at the same entrance');
    controller.destroy(); const count = requests.length; form.dispatchEvent(new w.Event('submit', { cancelable: true })); assert.equal(requests.length, count);
  } finally { controller.destroy(); client.destroy(); p.dom.window.close(); }
}
for (const mode of ['demo', 'network']) {
  const p = await page('student', mode);
  try {
    const d = p.w.document; assert.equal(d.querySelector('[data-auth-submit]').disabled, true);
    assert.equal(d.querySelector('[data-auth-retry]').hidden, mode === 'demo');
    assert.equal(d.querySelector('[data-demo-only]').hidden, mode !== 'demo');
    if (mode === 'network') assert.equal(p.client.readContext().mode, 'error');
  } finally { p.controller.destroy(); p.client.destroy(); p.dom.window.close(); }
}
for (const href of ['http://localhost:63342/website/student/login/index.html?coach=coach-new', 'file:///Users/test/website/student/login/index.html?coach=coach-new']) {
  const p = await page('student', 'demo', href);
  try {
    const link = new URL(p.w.document.querySelector('a[data-demo-only]').href);
    assert.equal(link.pathname, p.w.location.protocol === 'file:' ? '/Users/test/website/student/index.html' : '/website/student/index.html');
    assert.equal(link.searchParams.get('coach'), 'coach-new'); assert.equal(link.searchParams.get('access'), 'full');
    assert.equal(p.w.document.querySelector('[data-auth-submit]').disabled, true); assert.match(p.w.document.querySelector('[data-auth-message]').textContent, /本地 demo/);
  } finally { p.controller.destroy(); p.client.destroy(); p.dom.window.close(); }
}
console.log('Product client auth PASS (jsdom/mock transport): real POST forms, email/password/remember, Enter-compatible submit, errors/loading, visibility, student register, coach pending, admin login/no register, safe next/context, honest recovery, logout, teardown, explicit demo/network failure.');
