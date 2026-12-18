import assert from 'node:assert/strict';
import { freshStudentExperience } from './fixtures/student-experience.mjs';
const p = await freshStudentExperience();
try {
 const node = p.$('input[name="studentCoachFilter"]');
 assert(node);
 node.focus();
 const before = JSON.stringify(p.store.readWorkspace());
 p.api.renderStudentPage(); p.api.renderStudentPage();
 assert.equal(p.doc.activeElement, node, 'Calendar redraw does not replace focused filter nodes.');
 assert.equal(JSON.stringify(p.store.readWorkspace()), before);
 assert.equal(p.posts.length, 0);
 const controller = p.api.initializeStudentApp(); controller.destroy(); p.api.initializeStudentApp();
 assert.equal(p.doc.querySelectorAll('input[name="studentCoachFilter"][value="all"]').length, 1);
 assert.equal(p.doc.querySelectorAll('.student-calendar-card').length <= 1, true);
 console.log('React student calendar/filter lifecycle PASS: synchronous roots, focused native node, pure projection, single mount after destroy. Mock transport/jsdom.');
} finally { p.close(); }
