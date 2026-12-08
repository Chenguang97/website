import assert from 'node:assert/strict';
import { freshStudentExperience, waitFor, setup } from './fixtures/student-experience.mjs';
import { studentRequestStatus, requestReceiptMessage } from '../js/student/workflow-view.mjs';
for (const status of ['agreed', 'ended', 'expired']) for (const instant of [0, Date.parse('2040-01-01')]) {
  const result = studentRequestStatus({ status, expiresAt: '2035-01-01' }, instant);
  assert.equal(result.status, status, 'Canonical terminal status must survive both sides of expiresAt.');
  assert.equal(result.negotiating, false);
}
assert.equal(studentRequestStatus({ status: 'negotiating', expiresAt: '2035-01-01' }, Date.parse('2034-01-01')).status, 'negotiating');
assert.equal(studentRequestStatus({ status: 'negotiating', expiresAt: '2035-01-01' }, Date.parse('2036-01-01')).status, 'expired');
assert.equal(requestReceiptMessage(), '未发送');
for (const outcome of ['partial', 'unknown', 'unapplied']) {
  const page = await freshStudentExperience({ outcomes: outcome === 'partial' ? [undefined, '409'] : outcome === 'unknown' ? ['lost'] : [] });
  try {
    const { $, api, w, posts, store } = page;
    w.testLogoutResult = false; assert.equal(api.initializeStudentApp().beforeLogout(), false, 'App must delegate the actual service port beforeLogout result.'); w.testLogoutResult = true;
    $('#studentSpecialRequests').open = true; page.fill(true);
    const values = () => JSON.stringify([...$('#studentRequestForm').elements].filter(node => node.matches('input,select,textarea')).map(node => [node.id, node.value]));
    const fields = values();
    const facts = JSON.stringify(store.readWorkspace().data.slots);
    if (outcome === 'unapplied') w.rejectOwnerApplication = true;
    page.submit(); await waitFor(() => !api.studentCommands.read().busy, 'Actual command must settle.');
    if (outcome === 'partial') {
      assert.equal(posts.length, 2); assert.equal(store.readWorkspace().data.bookingRequests.length, 1);
      assert($('#studentBatchResults').textContent.includes('商议已建立'));
      assert($('#studentBatchResults').textContent.includes('未完成提交'));
      await api.studentCommands.refresh(); page.submit(); await waitFor(() => !api.studentCommands.read().busy && !$('#studentRequestDialog').open, 'Continue only unsuccessful party.');
      assert.deepEqual(posts.map(row => row.command.payload.coachId), ['coach1', 'coach2', 'coach2']);
      assert.equal(store.readWorkspace().data.bookingRequests.length, 2);
    } else if (outcome === 'unknown') {
      assert.equal(posts.length, 1); assert($('#studentBatchResults').textContent.includes('结果待确认')); assert($('#studentBatchResults').textContent.includes('未发送'));
      const operation = JSON.stringify(posts[0]);
      const unresolved = $('#studentRequestForm').innerHTML;
      $('[data-action="send-multi-coach-request"]').click();
      assert.equal($('#studentRequestForm').innerHTML, unresolved, 'Reopening cannot reset unresolved feedback or its form.');
      assert.equal(values(), fields, 'Native targets/lesson/price/location/date/message must remain unchanged.');
      assert.equal(posts.length, 1);
      await api.studentCommands.retry(); assert.equal(JSON.stringify(posts[1]), operation, 'Original command/key/price/location/lesson must be replayed byte for byte.');
      page.submit(); await waitFor(() => !api.studentCommands.read().busy && !$('#studentRequestDialog').open, 'Continue skips confirmed replayed party.');
      assert.deepEqual(posts.map(row => row.command.payload.coachId), ['coach1', 'coach1', 'coach2']);
    } else {
      assert.equal(posts.length, 1); assert.equal(api.studentCommands.read().last.committed, true); assert.equal(api.studentCommands.read().last.applied, false);
      assert($('#studentBatchResults').textContent.includes('服务器已提交，资料待同步'));
      assert(!$('#studentBatchResults').textContent.includes('商议已建立'));
      assert($('#studentBatchResults').textContent.includes('未发送'));
      w.rejectOwnerApplication = false; await api.studentCommands.refresh();
      assert($('#studentBatchResults').textContent.includes('商议已建立'));
      page.submit(); await waitFor(() => !api.studentCommands.read().busy && !$('#studentRequestDialog').open, 'Continue must not duplicate committed/apply-recovered party.');
      assert.equal(posts.length, 2);
    }
    assert.equal(JSON.stringify(store.readWorkspace().data.slots), facts, 'Creating requests never reserves, cancels or moves a booking.');
    for (const request of store.readWorkspace().data.bookingRequests) assert.equal(request.status, 'negotiating');
    const oldResults = $('#studentBatchResults').textContent;
    $('[data-action="new-student-request"]').click();
    assert.equal($('#studentBatchResults').textContent, '', 'A separate new interaction must not mix old results.');
    assert(oldResults);
    assert.equal(api.studentCommands.read().blocked, false);
  } finally { page.close(); }
}
console.log('Student request experience PASS: canonical agreed/ended across expiry, real partial/unknown/committed-unapplied feedback and untouched booking facts; original key recovery, no reopen reset, new-result isolation, explicit logout port. Mock transport and test-only owner refusal port, not HTTP.');

const terminalFixture = setup({ bookingRequests: ['agreed', 'ended'].map((status, index) => ({ id: `terminal-${status}`, type: 'special-booking', studentUserId: 's1', coachId: 'coach1', status, waitingFor: null, acceptedBy: ['student', 'coach'], expiresAt: '2035-01-02T15:00:00Z', events: [], proposal: { version: 1, date: '2035-01-08', start: '12:00', end: '12:30', lessonId: 'l30', location: 'Zoom', price: 60 } })) });
const terminal = await freshStudentExperience({ fixture: terminalFixture });
try {
  for (const instant of [Date.parse('2035-01-01'), Date.parse('2040-01-01')]) {
    terminal.w.Date.now = () => instant;
    // Actual service projection/render reuses canonical terminal status.
    await terminal.api.studentCommands.refresh();
    assert(terminal.$('[data-student-request="terminal-agreed"]').textContent.includes('已达成'));
    assert(terminal.$('[data-student-request="terminal-ended"]').textContent.includes('已结束'));
    assert(!terminal.$('[data-student-request="terminal-agreed"]').textContent.includes('已到期'));
    assert(!terminal.$('[data-student-request="terminal-ended"]').textContent.includes('已到期'));
    assert.equal(terminal.doc.querySelectorAll('[data-action="student-request-accept"]').length, 0);
  }
} finally { terminal.close(); }
console.log('Actual terminal record render PASS before/after expiry: agreed/ended labels and no accept controls remain canonical.');
