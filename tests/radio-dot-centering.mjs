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
assert.equal(base.background, 'var(--radio-fill)', 'no separately rasterized gradient');
assert.equal(base.display, 'inline-grid');
assert.equal(base['place-items'], 'center');
assert.equal(base['box-sizing'], 'border-box');
assert.equal(base.border, '2px solid var(--radio-ring)');
const dot = rule('input[type="radio"]::before');
assert.equal(dot.content, '\"\"');
assert.equal(dot.width, '6px'); assert.equal(dot.height, '6px');
assert.equal(dot['border-radius'], '50%');
assert.equal(dot.background, 'var(--radio-dot)');
assert.equal(dot['box-shadow'], '0 0 1px var(--radio-dot)', 'one CSS pixel blur gives a soft edge at 2x, without moving the solid dot');
assert.equal(dot['pointer-events'], 'none');
// 16px outer box - 2px borders - 6px dot = symmetric 3px gaps.
assert.equal((16 - 2 * 2 - 6) / 2, 3);
for (const declarations of [base, dot]) {
  assert.doesNotMatch(Object.values(declarations).join(';'), /\d+\.\d+px|gradient|translate|top:|left:/, 'integer geometry without offset transforms');
}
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
  const weekly = dom.window.document.getElementById('coachArrangementWeekly');
  const free = dom.window.document.getElementById('coachArrangementFree');
  assert.equal(weekly.checked, true);
  free.click(); assert.equal(free.checked, true); assert.equal(weekly.checked, false, 'native radio group remains exclusive');
  free.focus(); assert.equal(dom.window.document.activeElement, free, 'native keyboard focus retained');
  free.disabled = true; weekly.click(); free.click();
  assert.equal(weekly.checked, true); assert.equal(free.checked, false, 'disabled radio cannot change the native group');
} finally { dom.window.close(); }
// Do not fabricate a student radio to satisfy a screenshot checklist.
const student = new JSDOM(fs.readFileSync('student/index.html', 'utf8'));
try { assert.equal(student.window.document.querySelectorAll('input[type="radio"]').length, 0, 'student has no native radio today'); }
finally { student.window.close(); }
console.log('radio dot centering: integer grid/dot and soft edge, state colours, coach real controls and student absence PASS; physical Retina centering requires independent screenshots');
