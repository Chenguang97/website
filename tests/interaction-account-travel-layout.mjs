import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as cssTree from 'css-tree';
import { page } from './coach-editor-support/page.mjs';

// Layout contract on actual role markup, not a jsdom physical-width claim.
// The original non-author verifies real390/760/1440 geometry in host Chrome.
const profile = cssTree.parse(fs.readFileSync('css/coach-profile.css', 'utf8'));
const account = cssTree.parse(fs.readFileSync(process.env.ACCOUNT_LAYOUT_CSS || 'css/account-sections.css', 'utf8'));
const base = [];
cssTree.walk(profile, { visit: 'Rule', enter(rule) {
  if (['.profile-field', '.profile-field-travel', '.profile-field-travel>label', '.profile-field-conditions textarea'].includes(cssTree.generate(rule.prelude))) base.push(cssTree.generate(rule));
} });
const small = [];
cssTree.walk(account, { visit: 'Atrule', enter(rule) {
  if (rule.name === 'media' && cssTree.generate(rule.prelude) === '(max-width:640px)') rule.block.children.forEach(child => small.push(cssTree.generate(child)));
} });
const p = await page({ configure(backend) {
  const snapshot = backend.store.readWorkspace();
  Object.assign(snapshot.data.coachProfiles.coach1, { travelsToOtherRinks: true, travelConditions: 'Independent travel draft' });
  backend.store.transaction(() => backend.store.writeWorkspace({ expectedRevision: snapshot.revision, data: snapshot.data }));
} });
try {
  const { d, w, api } = p, form = d.getElementById('coachProfileForm');
  form.querySelector('[data-account-section="skating"] [data-section-edit]').click();
  const field = d.getElementById('travelConditions'), label = field.parentElement, group = label.parentElement;
  assert.equal(label.id, 'travelConditionsLabel'); assert.equal(label.control, field); assert(label.matches('label.profile-field'));
  assert(group.matches('.profile-field-travel')); assert.equal(group.children.length, 2);
  assert.equal(field.value, 'Independent travel draft'); assert(!label.classList.contains('is-hidden'));
  const before = p.backend.store.readWorkspace(), owner = JSON.stringify(api.owner.readProfileState('coach1'));
  const style = d.createElement('style'); d.head.append(style);
  for (const viewport of [390, 760, 1440]) {
    // jsdom lacks @layer/media layout: use the exact parsed applicable rules.
    style.textContent = [...base, ...(viewport <= 640 ? small : [])].join('\n');
    const columns = w.getComputedStyle(group).gridTemplateColumns.replace(/\s/g, '');
    assert.equal(columns, viewport <= 640 ? 'minmax(0,1fr)' : 'minmax(200px,260px)minmax(0,1fr)', `${viewport}: narrow select/conditions must stack; established wider columns stay unchanged.`);
    assert.equal(w.getComputedStyle(label).display, 'grid');
    assert.equal(w.getComputedStyle(label).gridTemplateColumns, 'none', 'Parent travel columns are not inherited into the inner label.');
    assert(!['hidden', 'clip'].includes(w.getComputedStyle(group).overflow));
  }
  assert.deepEqual(p.backend.store.readWorkspace(), before); assert.equal(JSON.stringify(api.owner.readProfileState('coach1')), owner); assert.equal(p.commands.length, 0);
  field.value = 'Updated travel conditions'; field.focus(); field.setSelectionRange(2, 8);
  for (const key of ['basic', 'skating']) { const panel = form.querySelector(`[data-account-section="${key}"]`); if (panel.dataset.editing !== 'true') panel.querySelector('[data-section-edit]').click(); }
  assert.strictEqual(d.getElementById('travelConditions'), field); assert.equal(field.value, 'Updated travel conditions'); assert.equal(field.selectionEnd, 8);
  const receipt = await api.profile.saveCoachProfile({ preventDefault() {}, submitter: form.querySelector('[data-section-save="skating"]') }); assert(receipt.ok);
  assert.equal(p.commands[0].payload.profile.travelConditions, 'Updated travel conditions');
  assert.equal(p.backend.store.readWorkspace().data.coachProfiles.coach1.travelConditions, 'Updated travel conditions');
  assert.deepEqual(p.backend.store.readWorkspace().data.slots, before.data.slots);
  assert.equal(p.errors.length, 0, p.errors.join('\n'));
} finally { p.api.app.initializeCoachApp().destroy(); p.w.close(); }
console.log('D-003 travel layout contract PASS: actual parent/label grid anatomy,390 single column and unchanged760/1440 rule contract, native editing/section retention and existing save payload. NO browser geometry/TCP claim.');
