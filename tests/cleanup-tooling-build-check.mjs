import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-tooling-check-'));
try {
  for (const dir of ['scripts', 'server', 'tests', 'js/one', 'js/two', 'pages']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.symlinkSync(fs.realpathSync('node_modules'), path.join(root, 'node_modules'), 'dir');
  fs.copyFileSync('scripts/check-modules.mjs', path.join(root, 'scripts/check-modules.mjs'));
  const put = (file, source) => fs.writeFileSync(path.join(root, file), source);
  put('index.html', '<script type="module" src="/js/one/entry.mjs?v=1#boot"></script>');
  put('pages/index.html', `<script type='module' src='../js/two/entry.mjs'></script>
    <script type='module' src='/js/one/entry.mjs'></script>
    <script type='module' src='https://example.test/remote.mjs'></script>`);
  put('js/one/entry.mjs', 'import { value } from "../value.mjs"; console.log(window.location, value);');
  put('js/two/entry.mjs', 'import("../value.mjs").then(console.log);');
  put('js/value.mjs', 'export const value = 42;');
  const run = () => spawnSync(process.execPath, [path.join(root, 'scripts/check-modules.mjs')], { cwd: os.tmpdir(), encoding: 'utf8' });
  let result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /entry bundling passed \(2 entries\)/, 'All discovered entries, including same basename in different directories, must bundle.');
  assert(!fs.existsSync(path.join(root, '.module-check')), 'Check must leave no bundle artifacts.');
  put('js/two/entry.mjs', 'import { missing } from "../value.mjs"; console.log(missing);');
  result = run();
  assert.notEqual(result.status, 0, 'Invalid export in the second entry must fail.');
  assert.match(result.stderr, /No matching export/);
  put('js/two/entry.mjs', 'import("node:fs");');
  result = run();
  assert.notEqual(result.status, 0, 'Browser entry must reject Node-only dependencies.');
  assert.match(result.stderr, /Could not resolve "node:fs"/);
  put('js/two/entry.mjs', 'console.log("valid");');
  put('server/unreferenced.mjs', 'const = ;');
  assert.notEqual(run().status, 0, 'Syntax checking must still include non-entry source files.');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log('Tooling build check PASS: HTML discovery, deduplication, same-name entries, illegal exports, browser platform, full syntax and no artifacts.');
