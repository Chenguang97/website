import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildSync } from 'esbuild';

const localCss = fs.readFileSync('css/service-auth.css', 'utf8');
const bundle = buildSync({ stdin: { contents: `export {initializeAuthPage} from './js/service/auth-page.js'; export {createProductClient} from './js/service/client.js';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'authStyleTest' }).outputFiles[0].text;
for (const role of ['student', 'coach', 'admin']) {
  const file = `${role}/login/index.html`;
  const source = fs.readFileSync(file, 'utf8');
  const html = source.replace(/<link rel="stylesheet" href="([^"]+)"\s*\/>/g, (_, href) => `<style data-source="${href.split('?')[0]}">${fs.readFileSync(path.resolve(path.dirname(file), href.split('?')[0]), 'utf8')}</style>`);
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(String(error)));
  const dom = new JSDOM(html, { url: `https://auth-style.test/${role}/login/index.html`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window, d = w.document, style = node => w.getComputedStyle(node);
  let controller, client;
  try {
    const sheets = [...d.querySelectorAll('style[data-source]')];
    const localSheet = sheets.at(-1);
    assert.equal(localSheet.dataset.source, '../../css/service-auth.css', 'local completion must load after shared theme');
    assert.equal(d.body.classList.contains('service-auth-page'), true);
    assert.ok(localSheet.sheet.cssRules.length, 'new stylesheet must parse');
    for (const rule of localSheet.sheet.cssRules) for (const selector of rule.selectorText.split(',')) assert.ok(selector.trim().startsWith('.service-auth-page '), 'all completion selectors stay inside auth pages');
    const form = d.querySelector('[data-auth-form]'), nameLabel = form.elements.namedItem('name').closest('label');
    const eye = d.querySelector('[data-auth-visibility]'), recovery = d.querySelector('[data-auth-recovery]'), password = form.elements.namedItem('password');
    // Real parent browser evidence supplies physical hit-testing. This test checks
    // the stylesheet cascade and DOM state only; jsdom has no layout/hit testing.
    assert.equal(nameLabel.hidden, true); assert.equal(style(nameLabel).display, 'none', 'initial hidden name must stay hidden before auth fetch');
    for (const node of d.querySelectorAll('[hidden]')) assert.equal(style(node).display, 'none', `hidden ${node.tagName} must beat authored display`);
    assert.equal(style(eye).pointerEvents, 'auto');
    assert.equal(style(eye).position, 'absolute');
    assert.ok(parseFloat(style(eye).width) >= 44 && parseFloat(style(eye).height) >= 44, 'eye needs a full control hit area');
    assert.ok(parseFloat(style(password).paddingRight) >= parseFloat(style(eye).width) + parseFloat(style(eye).right) + 4, 'text padding must reserve the overlaid button plus gap');
    for (const node of [eye, recovery]) {
      assert.equal(style(node).borderTopWidth, '0px'); assert.equal(style(node).backgroundColor, 'rgba(0, 0, 0, 0)', 'normal light actions have no native gray face');
      assert.ok(parseFloat(style(node).minHeight) >= 44);
      assert.equal(node.type, 'button'); assert.equal(node.tabIndex, 0, 'retain native keyboard focus order');
      node.focus(); assert.strictEqual(d.activeElement, node, 'ordinary focus remains available');
    }
    assert.equal(style(d.querySelector('.auth-form-row')).overflow, 'visible', 'do not clip the native remember checkbox focus ring');
    // jsdom parses @layer but does not apply its legacy declarations. Inspect
    // that actual inherited rule via CSSOM; do not claim a browser hit-test.
    function findRule(rules, selector) {
      for (const rule of rules) {
        if (rule.selectorText === selector) return rule;
        if (rule.cssRules) { const found = findRule(rule.cssRules, selector); if (found) return found; }
      }
      return null;
    }
    const inheritedEye = findRule(sheets[0].sheet.cssRules, '.auth-eye');
    assert.equal(inheritedEye.style.getPropertyValue('pointer-events'), 'none');
    const outside = new JSDOM(html.replace('landing-body service-auth-page', 'landing-body'), { virtualConsole });
    try {
      const outsideEye = outside.window.document.querySelector('[data-auth-visibility]');
      for (const rule of localSheet.sheet.cssRules) assert.equal(outsideEye.matches(rule.selectorText), false, 'local completion cannot match another page root');
    } finally { outside.window.close(); }
    w.eval(bundle);
    client = w.authStyleTest.createProductClient({ origin: w.location.origin, staticFile: false, fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ service: true, user: null, csrfToken: null }) }) });
    controller = w.authStyleTest.initializeAuthPage({ role, documentRoot: d, locationRoot: w.location, client, navigate() { throw Error('this style test must not navigate'); } });
    await controller.ready;
    const submit = d.querySelector('[data-auth-submit]');
    assert.equal(submit.disabled, false, 'service connection finished before service-hidden assertions');
    assert.equal(nameLabel.hidden, true); assert.equal(style(nameLabel).display, 'none');
    for (const node of d.querySelectorAll('[data-demo-only]')) { assert.equal(node.hidden, true); assert.equal(style(node).display, 'none', 'connected service has no visible demo link'); }
    const register = d.querySelector('[data-auth-register]');
    if (register) {
      // DOM-only activation of the existing auth state machine. NOT pointer proof.
      register.dispatchEvent(new w.Event('click', { bubbles: true }));
      assert.equal(nameLabel.hidden, false); assert.notEqual(style(nameLabel).display, 'none');
      register.dispatchEvent(new w.Event('click', { bubbles: true }));
      assert.equal(nameLabel.hidden, true); assert.equal(style(nameLabel).display, 'none');
    }
    form.elements.namedItem('remember').checked = true;
    submit.disabled = true; form.setAttribute('aria-busy', 'true'); form.elements.namedItem('remember').disabled = true;
    assert.equal(style(submit).cursor, 'not-allowed'); assert.ok(Number(style(submit).opacity) <= .5);
    assert.equal(style(d.querySelector('.checkbox-row')).cursor, 'progress'); assert.equal(form.elements.namedItem('remember').checked, true, 'busy style must not change remember state');
    assert.deepEqual(errors, []);
  } finally { controller?.destroy(); client?.destroy(); w.close(); }
}
assert.equal(/all\s*:\s*(?:unset|initial)/.test(localCss), false, 'avoid discarding shared keyboard-focus styling');
console.log('Auth style PASS (jsdom cascade + mock session, 3 pages): declarative hidden before/after connection, name/register transitions, eye pointer-events/control geometry/text padding, light native buttons, native focus semantics, disabled/remember states and local scope. Physical pointer, hover, zoom and rendered layout remain parent browser verification.');
