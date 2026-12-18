import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as cssTree from 'css-tree';
import { studentWelcomeView, renderStudentWelcome } from '../js/student/welcome.js';
import { freshStudentExperience } from './fixtures/student-experience.mjs';

assert.deepEqual(studentWelcomeView({ service: true, fullAccess: true, user: { role: 'student', name: '  Student One  ', email: 'one@example.test' }, hour: 6 }), { title: 'Good morning, Student One!', mode: '' });
assert.equal(studentWelcomeView({ service: true, user: { role: 'student', email: 'one@example.test' }, hour: 12 }).title, 'Good afternoon, one@example.test!');
assert.equal(studentWelcomeView({ service: true, user: null }).mode, '公开课表');
assert.equal(studentWelcomeView({ service: false, fullAccess: true, user: null }).mode, '本地演示');
assert.equal(studentWelcomeView({ service: true, user: { role: 'coach', name: 'Foreign role' }, hour: 18 }).title, 'Good evening!');
const isolated = new JSDOM('<h2></h2><p></p>');
try {
  const elements = { studentHeading: isolated.window.document.querySelector('h2'), studentWelcomeMode: isolated.window.document.querySelector('p') };
  renderStudentWelcome(elements, studentWelcomeView({ service: true, user: { role: 'student', name: '<img src=x onerror=bad()>' } }));
  assert.equal(isolated.window.document.querySelector('img'), null); assert(elements.studentHeading.textContent.includes('<img'));
  assert(elements.studentWelcomeMode.hidden);
} finally { isolated.window.close(); }
const page = await freshStudentExperience();
try {
  const { $, doc, w, api } = page;
  const user = page.store.findUserById('s1');
  const hour = new w.Date().getHours();
  const greeting = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
  const title = `${greeting}, ${user.name}!`;
  assert.equal($('#studentHeading').textContent, title);
  assert.equal($('#studentHeading').getAttribute('lang'), 'en');
  assert(!doc.querySelector('#studentView > .section-header .eyebrow'));
  assert(!doc.querySelector('#studentView > .section-header').textContent.includes('学生工作台'));
  assert($('#studentWelcomeMode').hidden);
  assert.equal($('.student-welcome-mascot').getAttribute('src'), '../assets/snowball-welcome.png');
  assert.equal($('.role-home-link').getAttribute('href'), '../index.html');
  assert($('.role-home-link .role-home-link-icon').getAttribute('aria-hidden') === 'true');
  assert.equal(doc.querySelectorAll('[data-account-host]').length, 1); assert($('[data-account-host] [data-account-trigger]'));
  const frame = $('.student-workspace-container');
  assert(frame.contains($('.role-page-nav')) && frame.contains($('#studentView')));
  const tabs = [...doc.querySelectorAll('.student-page-tab')];
  const account = $('#studentAccountForm');
  assert.equal(doc.querySelector('#studentIdentityNote'), null, 'Readonly registration identity needs no unused explanation.');
  for (const [id, value] of [['studentAccountName', user.name], ['studentAccountEmail', user.email]]) {
    const identity = $(`#${id}`);
    assert.equal(identity.tagName, 'OUTPUT'); assert.equal(identity.value, value);
    assert.equal(identity.hasAttribute('data-student-profile'), false); assert.equal(identity.hasAttribute('aria-describedby'), false);
  }
  const controls = [...account.querySelectorAll('[data-student-profile]')], count = controls.length;
  const typed = 'Native edit remains in the sole account draft'; $('#studentAccountPhone').value = typed;
  $('#studentAccountPhone').dispatchEvent(new w.Event('input', { bubbles: true }));
  const before = JSON.stringify(page.store.readWorkspace());
  for (const tab of tabs) {
    tab.click(); assert.equal(tab.getAttribute('aria-selected'), 'true');
    assert.equal(doc.querySelectorAll('[data-student-content]:not([hidden])').length, 1);
    const panel = $(`#${tab.getAttribute('aria-controls')}`); assert(frame.contains(panel));
    if (panel.id === 'studentAccountPanel') {
      assert.equal(panel.querySelector('.student-panel-heading'), null, 'Account uses the approved single profile card, without the duplicate heading.');
      assert.equal(panel.querySelectorAll('form.account-profile-card').length, 1);
      assert(panel.querySelector('.account-sidebar [data-account-identity-name]'));
      assert.equal(panel.querySelectorAll('.account-sidebar [data-account-link]').length, 3);
      const sections = [...panel.querySelectorAll('.account-sections-content > [data-account-section]')];
      assert.deepEqual(sections.map(section => section.dataset.accountSection), ['basic', 'skating', 'preferences']);
      assert.equal(sections.filter(section => !section.hidden).length, 1);
      assert(sections.every(section => section.querySelector('[data-section-summary]') && section.querySelector('.account-section-heading h3')));
      for (const link of panel.querySelectorAll('[data-account-link]')) assert(sections.some(section => section.dataset.accountSection === link.dataset.accountLink));
    } else assert(panel.querySelector('.student-panel-heading h3'));
  }
  api.renderStudentPage(); api.renderStudentPage();
  assert.equal($('#studentHeading').textContent, title, 'Unsubmitted contact edits must not replace session identity');
  assert.equal($('#studentAccountPhone').value, typed); assert.equal(controls.length, count); assert.equal(account.querySelectorAll('[data-student-profile]').length, count);
  assert.equal(JSON.stringify(page.store.readWorkspace()), before); assert.equal(page.posts.length, 0, 'Pure presentation and navigation must never issue mutation commands.');
  assert.equal(doc.querySelectorAll('#studentAccountSave').length, 1); assert.equal($('#studentAccountSave').type, 'submit');
  assert.equal($('#studentAccountSave').form, account); assert($('#studentAccountMessage').textContent.includes('未保存'));
  assert(doc.querySelector('[aria-describedby="studentDeletionNote"]').disabled);
  tabs[0].focus(); tabs[0].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(doc.activeElement, tabs[1]); assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(doc.querySelectorAll('.student-tab-liquid').length, 1);
  api.initializeStudentApp().destroy(); api.initializeStudentApp(); assert.equal(doc.querySelectorAll('.student-tab-liquid').length, 1);
  assert.equal($('#studentAccountPhone').value, typed);
} finally { page.close(); }
const student = cssTree.parse(fs.readFileSync('css/student-product.css', 'utf8'));
const declarations = (tree, selector) => { const result = {}; cssTree.walk(tree, { visit: 'Rule', enter(node) { if (cssTree.generate(node.prelude) === selector) node.block.children.forEach(item => { if (item.type === 'Declaration') result[item.property] = cssTree.generate(item.value); }); } }); return result; };
const coach = cssTree.parse(fs.readFileSync('css/coach-profile.css', 'utf8'));
assert.equal(declarations(student, '.student-workspace-container').width, declarations(coach, 'body[data-page="coach"] .coach-workspace-container').width, 'All student tabs use the existing coach content width.');
const heading = declarations(student, 'body[data-page="student"] .student-welcome-row h2');
const coachHeading = declarations(coach, 'body[data-page="coach"] .coach-welcome-row h2');
for (const key of ['font-size', 'font-weight', 'line-height']) assert.equal(heading[key], coachHeading[key], `Welcome ${key} matches the actual coach system.`);
assert(!fs.readFileSync('css/student-product.css', 'utf8').includes("content: '已保存'"), 'No inferred success is painted when the actual owner feedback is empty.');
console.log('Student consistency presentation PASS: actual identity/public/demo, safe text, one frame and account host, native drafts/status, original tabs/liquid/keyboard/remount, no mutation commands, coach typography/frame contracts. No browser geometry claim.');
