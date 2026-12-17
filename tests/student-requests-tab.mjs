import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, now } from './fixtures/student-experience.mjs';

const later = minutes => ({ now: new Date(now.getTime() + minutes * 60000) });
const fixture = setup();
const id = fixture.command('s1', 'create-request', { coachId: 'coach1', proposal: { date, start: '12:00', end: '12:30', location: 'A', lessonId: 'l30', price: 60 }, message: 'Initial request' }, later(-30)).result.requestId;
fixture.command('c1', 'propose-request', { requestId: id, proposal: { price: 73 } }, later(-20));
const page = await freshStudentExperience({ fixture });
try {
  const { $, doc, w, api } = page;
  const tab = () => $('[data-student-panel="studentRequestsPanel"]');
  const badge = () => $('[data-request-badge]');
  const badgeCount = () => badge().hidden ? 0 : Number(badge().textContent);

  // Tab order and placement.
  assert.deepEqual([...doc.querySelectorAll('.student-page-tab')].map(button => button.firstChild.textContent), ['预约课程', '我的请求', '我的预约', '账户']);
  assert.equal($('#studentSpecialRequests').closest('[data-student-content]').id, 'studentRequestsPanel');
  assert(!$('#studentRequestEntry [data-action="new-student-request"]').hidden, 'Special request entry stays on the booking tab');
  assert.equal($('#studentRequestEntry').closest('[data-student-content]').id, 'studentBookPanel');
  // One title only, and no Local Demo notice outside the local Demo.
  assert.deepEqual([...$('#studentRequestsPanel').querySelectorAll('h3, h4')].filter(node => !node.closest('#studentRequests')).map(node => node.textContent), ['我的请求']);
  assert($('#studentRequestDemoTag').hidden);
  assert(!/本地 Demo/.test($('#studentRequestsPanel').textContent.replace($('#studentRequestDemoTag').textContent, '')));

  // Booking tab: an open, unviewed negotiation shows a badge and a hint above the calendar.
  assert($('#studentBookPanel').classList.contains('active'));
  assert.equal(badgeCount(), 1);
  assert.equal(tab().getAttribute('aria-label'), '我的请求，1 项未读');
  assert(!$('#studentRequestHint').hidden);
  assert.match($('#studentRequestHint').textContent, /有 1 个进行中的商议，1 个等你回应/);
  assert($('#studentRequestHint').compareDocumentPosition($('#studentSlots')) & w.Node.DOCUMENT_POSITION_FOLLOWING, 'Hint sits above the calendar');

  // The hint opens the requests tab at the request; viewing clears the badge.
  $('#studentRequestHint').click();
  assert($('#studentRequestsPanel').classList.contains('active'));
  assert.equal(doc.activeElement, $(`[data-student-request-select="${id}"]`));
  assert.equal(badgeCount(), 0);
  assert.equal(w.localStorage.getItem('ice-skating-student-active-panel-v1'), 'studentRequestsPanel', 'Tab memory matches the other tabs');

  // A coach reply arriving while the student is on another tab brings the badge back…
  $('[data-student-panel="studentBookingsPanel"]').click();
  fixture.command('c1', 'message-request', { requestId: id, message: 'Coach follow-up' }, later(5));
  await api.studentCommands.refresh();
  assert.equal(badgeCount(), 1);
  // …the student's own reply does not clear it; viewing does.
  tab().click();
  assert.equal(badgeCount(), 0);

  // A reply arriving while the requests tab is open is seen immediately.
  fixture.command('c1', 'message-request', { requestId: id, message: 'Coach second note' }, later(6));
  await api.studentCommands.refresh();
  assert($('.student-request-events').textContent.includes('Coach second note'));
  assert.equal(badgeCount(), 0);

  // Once the negotiation ends, nothing remains to point at.
  $('[data-student-panel="studentBookPanel"]').click();
  fixture.command('c1', 'end-request', { requestId: id }, later(7));
  await api.studentCommands.refresh();
  assert.equal(badgeCount(), 0);
  assert($('#studentRequestHint').hidden);

  // Keyboard navigation covers the new tab in order.
  $('[data-student-panel="studentBookPanel"]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert($('#studentRequestsPanel').classList.contains('active'));
} finally { page.close(); }
console.log('Student requests tab PASS: tab order/placement, single title, badge for unviewed open negotiations and later coach replies, cleared by viewing, hint above calendar jumps to the request, tab memory and keyboard order.');
