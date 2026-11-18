import { executeServiceCommand } from '../../service/operations.js';
import { readServiceSession } from '../../core/config.js';
import { runCoachServiceOperation, coachCanManage } from '../service-controller.js';
import { receiveCoachBookingChanges } from './refresh.js';

let undoToken = null;
let undoActor = null;
export function updateRemoteUndoButton() {
  const button = document.getElementById('coachRemoteUndo');
  if (button) button.hidden = !undoToken || undoActor !== readServiceSession()?.user?.id;
}
// Created outside the view callback scope: no options, nodes or retired DOM are
// retained by the pending operation's durable (same-page) receipt recorder.
function bookingReceiptRecorder(actorId, type, submittedToken) {
  return receipt => {
    if (actorId !== readServiceSession()?.user?.id) return;
    const token = receipt.data?.result?.undoToken;
    if (token) { undoToken = token; undoActor = actorId; }
    if (type === 'undo-booking' && submittedToken === undoToken) undoToken = null;
  };
}
export function runCoachBookingCommand(type, payload, options = {}) {
  if (!coachCanManage()) return Promise.resolve({ ok: false, code: 'coach-pending' });
  const actorId = readServiceSession()?.user?.id;
  return runCoachServiceOperation(options.key || `booking:${type}:${payload.requestId || payload.bookingId || ''}`, () => executeServiceCommand(type, payload), {
    ...options,
    recordReceipt: bookingReceiptRecorder(actorId, type, payload.token),
    success(receipt) {
      receiveCoachBookingChanges();
      updateRemoteUndoButton();
      options.success?.(receipt);
    },
  });
}
export function undoRemoteCoachBooking() {
  if (!undoToken || undoActor !== readServiceSession()?.user?.id) return Promise.resolve({ ok: false, code: 'empty' });
  const token = undoToken, button = document.getElementById('coachRemoteUndo');
  return runCoachBookingCommand('undo-booking', { token }, {
    busy(value) { if (button) button.disabled = value; },
    message: '已撤销上一次预约更改。',
  });
}
