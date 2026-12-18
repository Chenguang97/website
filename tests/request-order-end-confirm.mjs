import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { installDialogSupport, answerConfirmDialog, readConfirmDialog } from './fixtures/confirm-dialog.mjs';
import { bookingRequestActivityTime, sortBookingRequestHistory, sortOpenBookingRequests } from '../js/domain/booking-requests.mjs';

// Shared order: waiting on me first, then waiting on the other party; each newest first.
const request = (id, waitingFor, at, extra = {}) => ({ id, status: 'negotiating', waitingFor, createdAt: '2030-01-01T00:00:00Z', events: [{ type: 'message', at }], ...extra });
const open = [request('them-old', 'student', '2030-01-02T00:00:00Z'), request('me-old', 'coach', '2030-01-01T10:00:00Z'),
  request('them-new', 'student', '2030-01-05T00:00:00Z'), request('me-new', 'coach', '2030-01-04T00:00:00Z')];
assert.deepEqual(sortOpenBookingRequests(open, 'coach').map(r => r.id), ['me-new', 'me-old', 'them-new', 'them-old']);
assert.deepEqual(sortOpenBookingRequests(open, 'student').map(r => r.id), ['them-new', 'them-old', 'me-new', 'me-old']);
assert.deepEqual(open.map(r => r.id), ['them-old', 'me-old', 'them-new', 'me-new'], 'Sorting never mutates the source');
assert.equal(bookingRequestActivityTime({ createdAt: 'c', events: [{ type: 'request-extended', at: 'x' }] }), 'c', 'Extension is not a negotiation update');
assert.deepEqual(sortBookingRequestHistory([{ id: 'a', endedAt: '2030-01-01' }, { id: 'b', agreedAt: '2030-01-03' }, { id: 'c', expiredAt: '2030-01-02' }]).map(r => r.id), ['b', 'c', 'a']);

// Confirmation dialog: cancel by default focus, explicit confirm, Escape.
const dom = new JSDOM('<!doctype html><button id="origin">结束商议</button>');
const w = dom.window, d = w.document;
globalThis.window = w; globalThis.document = d;
installDialogSupport(w);
w.HTMLElement.prototype.scrollIntoView = () => {};
const { confirmEndNegotiation } = await import('../js/ui/confirm-dialog.js');
try {
  d.getElementById('origin').focus();
  let pending = confirmEndNegotiation({ doc: d });
  const dialog = readConfirmDialog(d);
  assert.equal(d.activeElement.dataset.confirmAction, 'cancel', 'Safe choice keeps initial focus');
  assert.equal(dialog.querySelector('[data-confirm-action="cancel"]').textContent, '继续商议');
  const confirm = dialog.querySelector('[data-confirm-action="confirm"]');
  assert.equal(confirm.textContent, '确认结束'); assert(confirm.classList.contains('danger-button'));
  assert.match(answerConfirmDialog(d, 'cancel'), /对话记录会保留.*已有预约不受影响/);
  assert.equal(await pending, false);
  assert.equal(d.activeElement.id, 'origin', 'Focus returns to the trigger');

  pending = confirmEndNegotiation({ doc: d });
  answerConfirmDialog(d, 'confirm');
  assert.equal(await pending, true);

  pending = confirmEndNegotiation({ doc: d });
  readConfirmDialog(d).dispatchEvent(new w.Event('cancel', { cancelable: true }));
  assert.equal(await pending, false, 'Escape continues the negotiation');
  assert.equal(d.querySelector('[data-confirm-dialog]'), null);
} finally { dom.window.close(); delete globalThis.window; delete globalThis.document; }
console.log('Confirm dialog PASS: shared request order (mine → theirs, newest first; history by finish time); end negotiation dialog defaults to 继续商议, 确认结束 is danger, Escape/cancel keep negotiating, focus returns.');
