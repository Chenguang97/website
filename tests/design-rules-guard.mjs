import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Design decisions confirmed on 2026-12-19 (design.md section 13.1):
// system fonts without Inter, one 2px brand focus ring, and the shared
// confirmation dialog instead of the browser's native confirm().
const files = (dir, pattern) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && pattern.test(entry.name))
  .map(entry => path.join(entry.parentPath, entry.name));

const nativeConfirm = /(?:\b(?:window|globalThis|self|defaultView)\s*\.\s*confirm\s*\()|(?:(?<![\w.$])confirm\s*\(\s*[`'"])/;
const confirmUses = files('js', /\.(?:js|mjs|jsx)$/).filter(file => nativeConfirm.test(readFileSync(file, 'utf8')));
assert.deepEqual(confirmUses, [], 'Confirmations use js/ui/confirm-dialog.js, never the native confirm().');

for (const file of files('css', /\.css$/)) {
  const css = readFileSync(file, 'utf8');
  assert(!/font-family\s*:[^;]*\bInter\b/.test(css), `${file}: font stacks use system fonts without Inter.`);
  assert(!/outline\s*:\s*3px\s+solid\s+#8a5a37/i.test(css), `${file}: focus rings use 2px brand colour, not 3px #8a5a37.`);
}
const systemStack = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
for (const file of ['css/base.css', 'css/design-system.css', 'css/public-profile.css']) assert(readFileSync(file, 'utf8').includes(`font-family: ${systemStack};`), `${file}: uses the confirmed system font stack.`);
assert(readFileSync('css/design-system.css', 'utf8').includes(':where(a, button, input, select, textarea, summary):focus-visible { outline: 2px solid var(--brand);'), 'Global focus ring is 2px brand colour.');
console.log('Design rules guard PASS: no native confirm() in js/, no Inter font stacks or 3px #8a5a37 focus rings in css/.');
