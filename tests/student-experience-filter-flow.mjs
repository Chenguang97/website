import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as css from 'css-tree';
import { freshStudentExperience } from './fixtures/student-experience.mjs';
const page = await freshStudentExperience();
try {
  const { $, api, doc, w } = page;
  const sheets = ['css/student-bookings.css', 'css/student-product.css'].map(file => css.parse(fs.readFileSync(file, 'utf8')));
  function positionAt(width) {
    let position;
    const visit = (list, active = true) => list.forEach(node => {
      if (!active) return;
      if (node.type === 'Atrule' && node.block) {
        const query = node.prelude ? css.generate(node.prelude) : '';
        const constraints = [...query.matchAll(/(min|max)-width\s*:\s*(\d+)px/g)];
        visit(node.block.children, node.name !== 'media' || constraints.every(([, kind, bound]) => kind === 'max' ? width <= +bound : width >= +bound));
      } else if (node.type === 'Rule') {
        let matches = false; try { matches = $('#studentCoachFilterPanel').matches(css.generate(node.prelude)); } catch {}
        if (matches) node.block.children.forEach(declaration => { if (declaration.type === 'Declaration' && declaration.property === 'position') position = css.generate(declaration.value); });
      }
    });
    sheets.forEach(sheet => visit(sheet.children)); return position;
  }
  for (const width of [320, 390, 700]) assert.equal(positionAt(width), 'static', `${width}: single-column panel must grow its fieldset and push subsequent controls.`);
  for (const width of [701, 768, 1024, 1440]) assert.equal(positionAt(width), 'absolute', `${width}: keep the existing desktop popup contract.`);
  const serialize = value => JSON.stringify(value, (_key, item) => item instanceof w.Set ? [...item] : item);
  const applied = serialize(api.readAppliedStudentFilters());
  $('#studentCoachSearch').focus(); $('input[name="studentCoachFilter"][value="coach1"]').click();
  const draft = serialize(api.readDraftStudentFilters());
  assert.notEqual(draft, applied); assert.equal(serialize(api.readAppliedStudentFilters()), applied);
  $('#studentRinkSearch').focus(); $('#studentRinkSearch').click();
  assert.equal(doc.activeElement, $('#studentRinkSearch')); assert.equal($('#studentRinkSearch').getAttribute('aria-expanded'), 'true');
  assert($('#studentCoachFilterPanel').classList.contains('is-hidden')); assert(!$('#studentRinkFilterPanel').classList.contains('is-hidden'));
  assert.equal(serialize(api.readDraftStudentFilters()), draft); assert.equal(serialize(api.readAppliedStudentFilters()), applied);
  $('#studentRinkSearch').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(doc.activeElement, $('#studentRinkSearch')); assert($('#studentRinkFilterPanel').classList.contains('is-hidden'));
  $('#studentCoachSearch').focus(); doc.body.click();
  assert($('#studentCoachFilterPanel').classList.contains('is-hidden')); assert.equal(serialize(api.readAppliedStudentFilters()), applied);
  $('[data-student-filter-panel="coach"]').click(); assert.equal(serialize(api.readAppliedStudentFilters()), draft, 'Only explicit confirmation consumes the same draft.');
} finally { page.close(); }
console.log('Student filter flow contract PASS: mobile 320/390/700 in-flow, desktop 701/768/1024/1440 popup; native focus+click switch, Escape/outside and unapplied/applied drafts preserved. CSS/DOM/event evidence; actual hit geometry requires parent Chrome.');
