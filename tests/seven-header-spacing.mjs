import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import * as cssTree from 'css-tree';

// Resolve the actual linked cascade for each test viewport. JSDOM does not
// implement media-query layout or screen rectangles; this is a style/focus test.
function linkedCss(html, role, width) {
  const tokens = {};
  const rules = nodes => [...nodes].map(node => {
    if (node.type === 'Atrule' && node.name === 'media') {
      const query = cssTree.generate(node.prelude);
      const limits = [...query.matchAll(/(min|max)-width:(\d+)px/g)];
      if (limits.length) return limits.every(([, kind, limit]) => kind === 'min' ? width >= Number(limit) : width <= Number(limit)) ? rules(node.block.children) : '';
    }
    return cssTree.generate(node);
  }).join('\n');
  const sheets = [...html.matchAll(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g)].map(([, href]) => {
    const tree = cssTree.parse(fs.readFileSync(path.resolve(role, href), 'utf8'));
    cssTree.walk(tree, { visit: 'Rule', enter(rule) {
      if (cssTree.generate(rule.prelude) !== ':root') return;
      for (const item of rule.block.children) if (item.type === 'Declaration' && item.property.startsWith('--')) tokens[item.property] = cssTree.generate(item.value);
    } });
    return rules(tree.children);
  });
  let css = sheets.join('\n');
  for (let i = 0; i < 12; i++) css = css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g, (original, name, fallback) => tokens[name] ?? fallback ?? original);
  return css;
}
for (const role of ['coach', 'student']) {
  const html = fs.readFileSync(`${role}/index.html`, 'utf8');
  for (const width of [390, 1024, 1101, 1440]) {
    const page = new JSDOM(html, { url: `https://header.test/${role}/` });
    try {
      const w = page.window, d = w.document, style = d.createElement('style');
      d.querySelectorAll('link[rel="stylesheet"]').forEach(link => link.remove());
      style.textContent = linkedCss(html, role, width); d.head.append(style);
      const nav = d.querySelector('.role-page-nav'), link = nav.querySelector('.role-home-link');
      const anchor = d.querySelector(role === 'coach' ? '.coach-welcome-group' : '.student-welcome-row');
      assert.equal(nav.parentElement, anchor, 'Welcome remains the vertical positioning anchor');
      assert(!anchor.contains(d.querySelector('[data-account-host]')), 'Account and pending are independent from the left entry');
      assert.equal(link.getAttribute('href'), '../index.html');
      assert.equal(link.textContent.trim(), '角色入口');
      assert.equal(nav.closest('[hidden], [inert]'), null);
      assert.equal(w.getComputedStyle(link).minHeight, '44px');
      link.focus(); assert.equal(d.activeElement, link);
      // Reinstall the cascade after focus: JSDOM caches prior computed styles.
      style.textContent = linkedCss(html, role, width).replaceAll(':focus-visible', ':focus');
      assert.match(w.getComputedStyle(link).outline, /^2px solid /);
      const css = w.getComputedStyle(nav);
      if (width > 1100) {
        assert.equal(css.position, 'absolute');
        assert.equal(css.top, '50%');
        assert.equal(css.transform, 'translateY(-50%)');
        const gap = Number(css.right.match(/calc\(100% \+ ([\d.]+)px\)/)?.[1]);
        assert(gap >= 24 && gap + Number.parseFloat(css.maxWidth) < 168, 'Entry has a distinct content gap while fitting within the existing left gutter');
      } else {
        assert.equal(css.position, 'static', 'Narrow entry stays in existing flow instead of projecting beyond the viewport');
        assert.equal(css.transform, 'none');
      }
    } finally { page.window.close(); }
  }
}
console.log('Seven header PASS: both actual linked cascades at 390/1024/1101/1440, separate wide gutter, original welcome anchor, 44px native entry focus and independent account mount. Not a browser-geometry claim.');
