import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
const theme = fs.readFileSync('css/design-system.css', 'utf8');
const tokens = Object.fromEntries([...theme.split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v]));
function resolved(css) {
  for (let i = 0; i < 10; i++) css = css.replace(/var\((--[\w-]+)\)/g, (match, token) => tokens[token] || match);
  return css.replace(/:hover\b/g, '[data-hover]').replace(/:focus-visible\b/g, '[data-focus]');
}
function styled(file) {
  return fs.readFileSync(file, 'utf8').replace(/<link\b[^>]*href="([^"]+)"[^>]*>/g, (tag, href) => tag.includes('rel="stylesheet"') ? `<style>${resolved(fs.readFileSync(path.resolve(path.dirname(file), href.split('?')[0]), 'utf8'))}</style>` : tag).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
}
for (const file of ['index.html', 'student/login/index.html', 'coach/login/index.html', 'admin/login/index.html', 'coach/profile.html', 'admin/index.html']) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(styled(file), { virtualConsole: vc, pretendToBeVisual: true, url: `https://site.test/website/${file}` });
  try {
    const d = dom.window.document, style = node => dom.window.getComputedStyle(node);
    for (const node of d.querySelectorAll('a[href]')) {
      assert(!node.href.startsWith('javascript:'));
      if (!file.startsWith('admin/')) assert(!new URL(node.href).pathname.includes('/admin/'), 'public pages do not add admin entry links');
    }
    if (file === 'coach/profile.html') {
      for (const button of d.querySelectorAll('.button')) {
        assert.equal(style(button).borderRadius, '999px');
        assert.equal(style(button).minHeight, '44px');
        const normal = style(button).backgroundColor; button.setAttribute('data-hover', '');
        assert.notEqual(style(button).backgroundColor, normal); button.removeAttribute('data-hover');
        button.setAttribute('aria-disabled', 'true'); button.setAttribute('data-hover', '');
        assert.equal(style(button).backgroundColor, normal, 'disabled public button must not present enabled hover');
      }
      assert.equal(style(d.querySelector('.profile-shell')).maxWidth, '1320px');
      const nav = d.querySelector('.section-nav');
      const visible = [...nav.children].find(node => !node.hidden); visible.classList.add('active');
      assert.equal(style(visible).borderBottomColor, 'rgb(82, 97, 73)');
    }
    if (file === 'admin/index.html') {
      assert.equal(style(d.querySelector('main')).display, 'block');
      const button = d.querySelector('#adminRefresh'); assert.equal(style(button).minHeight, '44px');
      button.disabled = true; const normal = style(button).backgroundColor; button.setAttribute('data-hover', '');
      assert.equal(style(button).backgroundColor, normal);
      assert.equal(style(d.querySelector('#adminProduct')).display, 'none', 'style never reveals gated admin product');
    }
    assert.deepEqual(errors, []);
  } finally { dom.window.close(); }
}
const bundle = (await build({ stdin: { contents: `export {startServicePage} from './js/service/startup.js'; export {createProductClient} from './js/service/client.js';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'entryTest' })).outputFiles[0].text;
for (const signed of ['admin', 'student', null]) {
  const dom = new JSDOM(fs.readFileSync('admin/index.html', 'utf8'), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://site.test/website/admin/index.html' });
  const w = dom.window, d = w.document; w.eval(bundle);
  const admin = role => role ? { id: 'actual-user', name: 'Current <name>', email: 'current@example.test', role, status: 'active' } : null;
  let cookie = admin(signed), fail = true, loads = 0, initialized = 0, destroys = 0, logoutCalls = 0;
  const nav = [], response = (body, status = 200) => ({ status, ok: status < 400, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
  const client = w.entryTest.createProductClient({ origin: w.location.origin, fetchImpl: async url => {
    if (url.endsWith('/session')) return response({ service: true, user: cookie, csrfToken: cookie ? 'csrf' : null });
    if (url.endsWith('/logout')) { logoutCalls++; if (fail) return response({ code: 'unavailable', message: '退出未确认' }, 503); cookie = null; return response({ service: true, user: null, csrfToken: null }); }
    return response({ service: true, revision: 1, user: cookie, data: { coachProfiles: {}, slots: [], scheduling: { configs: {} }, blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [] } });
  } });
  try {
    const result = await w.entryTest.startServicePage({ role: 'admin', client, documentRoot: d,
      locationRoot: { origin: w.location.origin, href: w.location.href, pathname: w.location.pathname, search: '', replace: destination => nav.push(destination), assign: destination => nav.push(destination) },
      initializeOwner: async () => { initialized++; return { ok: true }; }, load: async () => { loads++; return { destroy() { destroys++; } }; },
    });
    if (signed !== 'admin') {
      assert.equal(loads, 0); assert.equal(initialized, 0); assert.equal(d.querySelector('[data-account-trigger]'), null);
      assert.equal(result.code, signed ? 'role' : 'auth-required');
    } else {
      assert(result.ok); assert.equal(loads, 1); assert.equal(initialized, 1);
      const trigger = d.querySelector('[data-account-trigger]'), panel = d.querySelector('[data-account-panel]');
      assert(trigger); assert(panel.hidden); trigger.click(); assert(!panel.hidden);
      assert.equal(d.querySelector('[data-auth-identity-field="name"]').textContent, 'Current <name>');
      assert.equal(d.querySelector('[data-auth-identity-field="role"]').textContent, '管理员');
      assert.equal(logoutCalls, 0, 'opening account must not issue logout');
      d.querySelector('[data-auth-logout]').click(); await new Promise(done => setTimeout(done, 0));
      assert.equal(logoutCalls, 1); assert.equal(destroys, 0); assert.equal(client.readSession().user.role, 'admin'); assert.deepEqual(nav, []);
      assert.equal(d.querySelector('[data-auth-switch-message]').textContent, '退出未确认');
      fail = false; d.querySelector('[data-auth-switch]').click(); await new Promise(done => setTimeout(done, 0));
      assert.equal(logoutCalls, 2); assert.equal(destroys, 1); assert.equal(d.querySelector('[data-account-control]'), null);
      assert.equal(nav.at(-1), '/website/admin/login/index.html');
    }
  } finally { client.destroy(); w.close(); }
}
console.log('Shared entry consistency PASS: actual 6-page CSS cascade, public link boundaries and shared disabled states; admin reuses account disclosure; anonymous/wrong role never initialize; opening is read-only; failed logout retains identity/app; successful switch uses original logout and prefixed login path. jsdom/injected transport, no browser/TCP.');
