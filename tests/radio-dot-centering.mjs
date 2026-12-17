// R-004: every radio in every role is drawn by the shared design system so the
// checked dot is concentric with its ring (native 16px radios render it off-centre).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {JSDOM} from 'jsdom';

const theme = fs.readFileSync('css/design-system.css', 'utf8');
const rule = selector => {
  const match = theme.match(new RegExp(`(?:^|\\n)${selector.replace(/[[\]().:"]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  assert(match, `design system defines ${selector}`);
  return Object.fromEntries(match[1].split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const i = part.indexOf(':'); return [part.slice(0, i).trim(), part.slice(i + 1).trim()];
  }));
};

const base = rule('input[type="radio"]');
assert.equal(base.appearance, 'none', 'radio is self-drawn, not the native glyph');
assert.equal(base['-webkit-appearance'], 'none');
assert.equal(base['border-radius'], '50%');
assert.match(base.border, /^\S+ solid var\(--radio-ring\)$/, 'ring width is uniform on every side');
assert.match(base.background, /^radial-gradient\(circle closest-side, var\(--radio-dot\)/, 'dot is a gradient centred in the same box as the ring (no "at" offset)');
assert.doesNotMatch(base.background, /\bat\b/);
assert.equal(base['--radio-dot'], 'transparent', 'unchecked radios show no dot');
assert.equal(rule('input[type="radio"]:checked')['--radio-dot'], 'var(--brand)', 'checked dot keeps the brand colour');
assert.equal(rule('input[type="radio"]:checked')['--radio-ring'], 'var(--brand)');
assert(rule('input[type="radio"]:disabled')['--radio-ring'], 'disabled radios have their own ring colour');
assert(rule('input[type="radio"]:checked:disabled')['--radio-dot'], 'disabled checked radios have their own dot colour');
// Shared size stays on the combined checkbox/radio rule.
assert.match(theme, /input\[type="checkbox"\], input\[type="radio"\] \{[^}]*width: 16px; height: 16px;/);

// No page stylesheet may re-enable the native glyph or repaint the radio after the design system.
for (const file of ['coach/index.html', 'student/index.html', 'admin/index.html', 'coach/profile.html', 'index.html']) {
  const html = fs.readFileSync(file, 'utf8');
  const sheets = [...html.matchAll(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g)].map(([, href]) => href);
  const at = sheets.findIndex(href => href.endsWith('design-system.css'));
  for (const href of sheets.slice(at + 1)) {
    const css = fs.readFileSync(path.resolve(path.dirname(file), href), 'utf8');
    for (const [, selector, body] of css.matchAll(/([^{}]*)\{([^}]*)\}/g)) {
      if (/radio/.test(selector)) assert.doesNotMatch(body, /appearance|background|border/, `${href} must not restyle radios: ${selector.trim()}`);
    }
  }
}

// Runtime: radios on the coach page (the only role with radios today) get the self-drawn style.
const html = fs.readFileSync('coach/index.html', 'utf8');
const styled = html.replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g, (_, href) => `<style>${fs.readFileSync(path.resolve('coach', href), 'utf8')}</style>`);
const dom = new JSDOM(styled, {pretendToBeVisual: true});
try {
  const radios = [...dom.window.document.querySelectorAll('input[type="radio"]')];
  assert(radios.length >= 5, 'coach page renders arrangement-mode and optimisation-scope radios');
  for (const radio of radios) {
    const style = dom.window.getComputedStyle(radio);
    assert.equal(style.getPropertyValue('appearance') || style.getPropertyValue('-webkit-appearance'), 'none', `${radio.name} radio is self-drawn`);
    assert.equal(style.borderRadius, '50%');
  }
} finally { dom.window.close(); }
console.log('radio dot centering: ok');
