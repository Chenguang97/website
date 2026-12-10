import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as css from 'css-tree';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
import { open } from './product-domain-support/fixture.mjs';
const page = await freshStudentExperience({ fixture: setup({ slots: [open('one', '09:05', '11:00'), open('two', '09:05', '11:00', 'B', 'coach2')] }) });
try {
  const { $, api, doc, w } = page;
  confirmStudentDate(doc, '2035-01-08');
  await api.studentCommands.refresh();
  $('[data-view-mode="day"]').click();
  const cards = () => [...doc.querySelectorAll('#studentDayAvailability .student-day-course')];
  assert(cards().length >= 4, 'Both actual coaches and fitting lesson combinations must be visible.');
  assert.equal(doc.querySelector('#studentDayAvailability [data-action="choose-time"]'), null, 'Day has no intermediate coach-count expander.');
  const count = page.posts.length;
  for (const card of cards().filter(card => card.dataset.start === '09:05')) {
    assert.match(card.textContent, /09:05/); assert.match(card.textContent, /分钟/);
    assert.match(card.textContent, /Real Coach|Other/); assert.match(card.textContent, /A|B/);
    const expected = card.dataset.lessonId === 'l30' ? ['Lesson30', '$60'] : ['Lesson45', '$90'];
    expected.forEach(text => assert(card.textContent.includes(text)));
    card.focus(); card.click();
    assert($('#bookingDialog').open); assert(!$('#studentSlotOptionsDialog').open);
    assert.equal($('#bookingSlotId').value, card.dataset.id);
    assert.equal($('#bookingLessonId').value, card.dataset.lessonId);
    expected.forEach(text => assert($('#dialogTitle').textContent.includes(text)));
    $('#closeDialog').click(); assert.equal(doc.activeElement, card);
  }
  assert.equal(page.posts.length, count, 'Viewing or closing confirmation issues no booking command.');
  const before = cards().map(card => `${card.dataset.start}|${card.dataset.id}|${card.dataset.lessonId}`);
  api.renderStudentSlots(); assert.deepEqual(cards().map(card => `${card.dataset.start}|${card.dataset.id}|${card.dataset.lessonId}`), before);
  assert.equal(page.posts.length, count);
  $('#studentLessonDurationFilter').value = '30';
  $('#studentLessonDurationFilter').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert(cards().length); assert(cards().every(card => card.dataset.lessonId === 'l30'));
  assert.equal(new Set(cards().map(card => card.dataset.id)).size, new Set(before.map(key => key.split('|')[1])).size, 'Filtering lesson duration keeps each eligible coach/start.');
  $('[data-view-mode="week"]').click(); assert($('#studentSlots [data-action="choose-time"]'));
  assert.equal(cards().length, 0);
} finally { page.close(); }
const sheet = css.parse(fs.readFileSync('css/student-product.css', 'utf8'));
const rules = new Map();
css.walk(sheet, { visit: 'Rule', enter(rule) { const values = {}; rule.block.children.forEach(d => { if (d.type === 'Declaration') values[d.property] = css.generate(d.value); }); rules.set(css.generate(rule.prelude), values); } });
assert.equal(rules.get('body[data-page="student"] .student-day-calendar')['grid-auto-rows'], '132px');
assert.equal(rules.get('body[data-page="student"] .student-day-calendar>:is(.calendar-cell,.calendar-time)').height, '132px');
assert.equal(rules.get('body[data-page="student"] .student-day-course').flex, '0 0 230px');
assert.equal(rules.get('body[data-page="student"] .student-day-calendar>.student-day-options')['overflow-x'], 'auto');
console.log('Student day course cards PASS: real options/prices, direct confirmation, focus return, no booking side effect, repeat rendering, week unchanged, fixed time rows and bounded scrollable card widths (DOM/CSS contract; no browser geometry claim).');
