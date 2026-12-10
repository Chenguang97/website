import assert from 'node:assert/strict';
import { replaceFixtureSource } from './fixtures/source-transform.mjs';
import { page, tick } from './account-support/page.mjs';

assert.equal(replaceFixtureSource('before ANCHOR after', 'ANCHOR', 'port', 'test'), 'before port after');
for (const source of ['missing', 'ANCHOR ANCHOR']) {
  assert.throws(() => replaceFixtureSource(source, 'ANCHOR', 'port', 'changed production port'), /exactly one fixture anchor: changed production port/);
}
assert.throws(() => replaceFixtureSource('source', '', 'port', 'empty'), /exactly one/);

const pages = [];
try {
  const first = await page(); pages.push(first);
  const second = await page(); pages.push(second);
  const account = await page('account'); pages.push(account);
  const secondFacts = second.backend.store.inspect(), secondCache = second.api.client.readBootstrap();
  assert.notStrictEqual(first.api.owner, second.api.owner);
  assert.notStrictEqual(first.w, second.w);
  const field = first.d.getElementById('studentAccountPhone');
  field.value = 'private unsaved first page';
  assert.notEqual(second.d.getElementById(field.id).value, field.value);
  assert.notEqual(account.d.getElementById(field.id).value, field.value);
  field.value = '';
  first.allow(); first.succeed();
  first.d.querySelector('[data-account-trigger]').click();
  first.d.querySelector('[data-auth-logout]').click();
  for (let attempt = 0; attempt < 100 && first.cookie(); attempt++) await tick();
  assert.equal(first.cookie(), null, 'First window must really log out through startup/client.');
  assert.equal(second.cookie().id, 's1');
  assert.strictEqual(second.api.client.readBootstrap(), secondCache);
  assert.deepEqual(second.backend.store.inspect(), secondFacts);
  assert(account.api.account, 'Separately compiled account mode must retain its actual account controller.');
  for (const item of pages) assert.deepEqual(item.errors, []);
} finally {
  for (const item of pages) { item.api.scope.destroy(); item.api.client.destroy(); item.w.close(); }
}
console.log('Tooling fixtures PASS: instrumentation rejects missing/ambiguous anchors; cached text preserves independent simultaneous DOM, backend, module owner, session and account mode.');
