import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const local = fs.readFileSync('css/service-auth.css', 'utf8');
const marker = '\n/* Coach login home entry:';
const priorLocal = local.slice(0, local.indexOf(marker));
const theme = fs.readFileSync('css/design-system.css', 'utf8').split('}')[0];
const tokens = Object.fromEntries([...theme.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
// JSDOM does not resolve CSS custom properties. Expand existing theme tokens;
// pseudo-state attributes preserve selector specificity, not pointer/keyboard proof.
function resolved(css) {
  for (let n = 0; n < 10; n++) css = css.replace(/var\((--[\w-]+)\)/g, (value, name) => tokens[name] || value);
  return css.replace(/:hover\b/g, '[data-home-hover]').replace(/:focus-visible\b/g, '[data-home-focus]');
}
for (const role of ['coach', 'student', 'admin']) {
  const file = `${role}/login/index.html`, source = fs.readFileSync(file, 'utf8');
  const html = source.replace(/<link rel="stylesheet" href="([^"]+)"\s*\/>/g, (_, href) => `<style data-source="${href.split('?')[0]}">${resolved(fs.readFileSync(path.resolve(path.dirname(file), href.split('?')[0]), 'utf8'))}</style>`);
  const dom = new JSDOM(html, { url: `https://entry.test/website/${file}`, pretendToBeVisual: true });
  try {
    const w = dom.window, d = w.document, link = d.querySelector('.auth-back-link');
    const localSheet = d.querySelector('style[data-source="../../css/service-auth.css"]');
    const additions = [...localSheet.sheet.cssRules].filter(rule => rule.selectorText?.includes('coach-login-home'));
    assert.equal(additions.length, 4);
    if (role !== 'coach') {
      assert.equal(d.querySelector('.coach-login-home'), null);
      for (const rule of additions) assert.equal(link.matches(rule.selectorText), false, `${role} entry remains outside the coach-only selectors`);
      continue;
    }
    const rawAnchor = source.match(/<a class="auth-back-link student-page-back coach-login-home"[\s\S]*?<\/a>/)?.[0];
    assert(rawAnchor);
    assert.equal(link.textContent.trim(), '返回首页'); assert.equal(link.getAttribute('href'), '../../index.html');
    assert.equal(link.closest('form'), null); assert.equal(link.hasAttribute('data-auth-logout'), false);
    const icon = link.querySelector('svg'); assert(icon); assert.equal(icon.getAttribute('aria-hidden'), 'true'); assert.equal(icon.getAttribute('focusable'), 'false');
    const finalCss = localSheet.textContent;
    localSheet.textContent = resolved(priorLocal);
    const previousFont = parseFloat(w.getComputedStyle(link).fontSize);
    localSheet.textContent = finalCss;
    const normal = w.getComputedStyle(link);
    assert(parseFloat(normal.fontSize) >= previousFont * 1.2, 'Visible text grows with the control, not only its transparent hit area');
    assert(parseFloat(normal.minHeight) >= 44); assert(parseFloat(normal.borderTopWidth) > 0);
    assert.notEqual(normal.backgroundColor, 'rgba(0, 0, 0, 0)', 'Light visible surface accompanies the larger border');
    assert(parseFloat(w.getComputedStyle(icon).width) >= parseFloat(normal.fontSize) * 1.25, 'House icon has a deliberate visible proportion');
    assert.equal(normal.marginInlineStart, 'auto', 'The existing wrapping header may put the entry on its own right-aligned row');
    link.setAttribute('data-home-hover', '');
    assert.notEqual(w.getComputedStyle(link).backgroundColor, normal.backgroundColor);
    link.removeAttribute('data-home-hover'); link.focus(); assert.strictEqual(d.activeElement, link);
    link.setAttribute('data-home-focus', ''); assert.match(w.getComputedStyle(link).outline, /solid/);
    let destination = null, submissions = 0;
    d.querySelector('[data-auth-form]').addEventListener('submit', () => submissions++);
    link.addEventListener('click', event => { event.preventDefault(); destination = new URL(link.getAttribute('href'), w.location.href).pathname; });
    link.click(); assert.equal(destination, '/website/index.html'); assert.equal(submissions, 0, 'Home remains ordinary navigation, never a form submit/logout');
  } finally { dom.window.close(); }
}
console.log('Coach login home PASS: visible proportional text/icon/frame, hover/focus/native anchor, original prefixed destination and student/admin scope isolation. Real layout/fonts/zoom/click hit-testing require parent Chrome.');
