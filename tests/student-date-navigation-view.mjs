import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import * as cssTree from 'css-tree';
const html = fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const bundled = (await build({ stdin: { contents: `export { renderStudentViewDateRange } from './js/student/calendar-render.js'; export { setStudentViewMode } from './js/student/view-state.js';`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'dateView' })).outputFiles[0].text;
const dom = new JSDOM(html, { url: 'https://student.test/student/index.html', runScripts: 'outside-only' });
try {
 const { document } = dom.window; dom.window.eval(bundled); const api = dom.window.dateView;
 assert.equal(document.querySelectorAll('#studentViewDateRange').length, 1);
 assert.equal(document.querySelector('#studentDateFilter, #studentDateActions, #studentPendingDateMessage'), null, 'Superseded native box/pending controls must actually exit.');
 const region = document.querySelector('.student-date-navigation');
 const heading = region.firstElementChild;
 assert(heading.classList.contains('date-navigation-heading'));
 const titleButton = heading.querySelector('button#studentDateTrigger');
 assert(titleButton && titleButton.contains(document.querySelector('#studentViewDateRange')));
 assert.equal(titleButton.firstElementChild.tagName.toLowerCase(), 'svg', 'The calendar icon precedes the title in the same clickable group.');
 assert.deepEqual([...region.querySelectorAll('.date-navigation-actions > button')].map(button => button.id || button.dataset.action), ['student-week','student-today','student-week']);
 assert.equal(document.querySelector('#studentDateTrigger').getAttribute('aria-controls'), 'studentDatePopover');
 assert.equal(document.querySelector('#studentDatePopover').getAttribute('role'), 'dialog'); assert(document.querySelector('#studentDatePopover').hidden);
 api.setStudentViewMode('week'); api.renderStudentViewDateRange('2026-12-31', '2026-12-28');
 assert.equal(document.querySelector('#studentViewDateRange').textContent, '2026年12月28日–2027年1月3日');
 api.renderStudentViewDateRange('2026-12-09', '2026-12-07');
 assert.equal(document.querySelector('#studentViewDateRange').textContent, '2026年12月7日–12月13日');
 api.setStudentViewMode('day'); api.renderStudentViewDateRange('2026-12-31');
 assert.equal(document.querySelector('#studentViewDateRange').textContent, '2026年12月31日');
 assert.equal(document.querySelectorAll('[data-view-mode]').length, 2); assert(document.querySelector('[data-action="student-show-all-day"]'));
} finally { dom.window.close(); }
console.log('Student date navigation view PASS: single real day/week/cross-year title, original day/week/all-day controls and step buttons, accessible title/calendar-icon group, superseded native box removed. Shared picker runtime not exercised by this isolated rendering check.');

// Match the actual same-level coach typography at both sides of its breakpoint.
const studentStyle = cssTree.parse(fs.readFileSync('css/student-product.css', 'utf8'));
const coachStyle = cssTree.parse(fs.readFileSync('css/coach-profile.css', 'utf8'));
function ruleAt(tree, selector, width) {
  const result = {};
  const visit = list => list.forEach(node => {
    if (node.type === 'Atrule' && node.block) {
      const query = node.prelude ? cssTree.generate(node.prelude) : '';
      const bounds = [...query.matchAll(/(min|max)-width\s*:\s*(\d+)px/g)];
      if (node.name !== 'media' || bounds.every(([, kind, bound]) => kind === 'max' ? width <= +bound : width >= +bound)) visit(node.block.children);
    } else if (node.type === 'Rule' && cssTree.generate(node.prelude) === selector) {
      node.block.children.forEach(item => { if (item.type === 'Declaration') result[item.property] = cssTree.generate(item.value); });
    }
  });
  visit(tree.children); return result;
}
for (const width of [390, 700, 760, 761, 1024, 1440]) {
  const student = ruleAt(studentStyle, 'body[data-page="student"] .student-view-date-range', width);
  const coach = ruleAt(coachStyle, '.bookings-panel .booking-week-title', width);
  for (const key of ['font-size', 'font-weight', 'line-height', 'color']) assert.equal(student[key], coach[key], `${width}px: student date ${key} must match the approved coach level.`);
  assert.equal(student['font-size'], width <= 760 ? '20px' : '24px');
  assert.equal(ruleAt(studentStyle, '.student-date-navigation', width)['flex-wrap'], 'wrap', 'Date controls keep the existing responsive wrapping.');
  assert(parseFloat(ruleAt(studentStyle, 'body[data-page="student"] .student-welcome-row h2', width)['font-size']) > parseFloat(student['font-size']), 'Welcome remains above the date title in hierarchy.');
}
console.log('Student date typography PASS: same coach date level at 390/700/760/761/1024/1440, original flex wrapping and welcome hierarchy retained. CSS contract only; actual rects require parent Chrome.');
