import { h as element, Fragment } from '../ui/react.js';
import { canAcceptBookingRequest, sortBookingRequestHistory, sortOpenBookingRequests } from "../domain/booking-requests.mjs";
import { studentRequestStatus, studentRequestStateLabel, studentRequestType, studentRequestResult, requestRoleLabel, requestEventLabel } from './workflow-view.mjs';

import { ConversationEntries } from '../ui/conversation-view.mjs';

export function renderStudentRequestFeedback(state) {
  if (!state.message || (!state.busy && !state.last)) return null;
  return element(Fragment, null, element('span', null, state.message), state.last && !state.busy && element('button', { type: 'button', className: 'ghost-button', 'data-student-service': 'refresh' }, '刷新与同步'),
    state.last && !state.busy && state.last.committed === 'unknown' && state.last.operation && element('button', { type: 'button', className: 'ghost-button', 'data-student-service': 'retry' }, '重试原请求'));
}

// Student presentation of the same record → proposal → conversation pattern
// used by the coach workspace. Commands and request state remain in workflows.
export function renderStudentRequestWorkspace({ requests, selectedId, data, coachName, instantLabel, drafts, blocked, historyOpen = false, selectedWasInHistory = false }) {
  if (!requests.length) return element('p', { className: 'empty-state' }, '暂无约课请求。');
  const { open, history } = orderStudentRequests(requests);
  const selected = requests.find(request => request.id === selectedId) || open[0] || history[0];
  const showHistory = historyOpen || (history.includes(selected) && !selectedWasInHistory);
  const record = request => {
    const status = studentRequestStatus(request), proposal = request.proposal || {};
    return element('button', { key: request.id, type: 'button', className: `student-request-record ${request.id === selected.id ? 'is-selected' : ''} ${status.negotiating && request.waitingFor === 'student' ? 'needs-response' : ''}`, 'data-student-request-select': request.id, 'data-student-request': request.id, 'aria-pressed': request.id === selected.id, 'aria-controls': 'studentRequestDetail' },
      element('span', { className: 'student-request-record-heading' }, element('strong', null, coachName(request.coachId)), element('span', null, studentRequestStateLabel(request, status))), element('span', null, `${studentRequestType(request)} · ${proposal.date} · ${proposal.start}–${proposal.end}`), element('span', null, proposal.location));
  };
  return element('div', { className: 'student-request-workspace' }, element('aside', { className: 'student-request-master', 'aria-label': '商议记录' },
    open.length ? open.map(record) : element('p', { className: 'empty-state' }, '暂无进行中的商议。'), history.length > 0 && element('details', { className: 'request-history', 'data-student-request-history': true, open: showHistory },
      element('summary', null, element('span', { className: 'request-history-title' }, '历史请求'), element('span', { className: 'student-request-history-count', 'aria-label': `${history.length} 个历史请求` }, history.length), element('svg', { className: 'control-chevron', viewBox: '0 0 16 16', 'aria-hidden': true }, element('path', { d: 'm3 6 5 5 5-5' }))), element('div', { className: 'request-history-list' }, history.map(record)))),
    element('section', { key: selected.id, id: 'studentRequestDetail', className: 'student-request-detail', 'aria-labelledby': 'studentRequestDetailTitle', 'data-student-request-detail': selected.id }, renderDetail(selected, { data, coachName, instantLabel, drafts, blocked })));
}

// Open requests waiting on the student first, then those waiting on the
// coach (each newest first); finished requests go to the collapsed history.
export function orderStudentRequests(requests, now = Date.now()) {
  const isOpen = request => studentRequestStatus(request, now).negotiating;
  return { open: sortOpenBookingRequests(requests.filter(isOpen), 'student'), history: sortBookingRequestHistory(requests.filter(request => !isOpen(request))) };
}

function renderDetail(request, { data, coachName, instantLabel, drafts, blocked }) {
  const proposal = request.proposal || {}, status = studentRequestStatus(request);
  const original = data.slots?.find(slot => slot.id === request.bookingId);
  const resultingBooking = data.slots?.find(slot => slot.specialRequestId === request.id && slot.booked && slot.status !== 'Cancelled');
  const accepted = request.acceptedBy?.includes('student');
  const canAccept = canAcceptBookingRequest(request, 'student');
  const messages = [...(request.events || [])];
  if (request.note) messages.unshift({ type: 'message', actorRole: request.proposerRole || 'student', message: request.note, at: request.createdAt });
  const entries = messages.map(event => {
    const time = event.at ? { at: event.at, timeLabel: instantLabel(event.at, true), timeTitle: instantLabel(event.at) } : {};
    if (event.type !== 'message') return { kind: 'system', className: 'student-request-system-event', text: `${requestRoleLabel(event.actorRole)} · ${requestEventLabel(event.type)}${event.message ? `：${event.message}` : ''}`, ...time };
    const own = event.actorRole === 'student';
    return { kind: 'message', own, name: own ? '我' : event.actorName || (event.actorRole === 'coach' ? coachName(request.coachId) : requestRoleLabel(event.actorRole)), text: event.message || '', ...time };
  });
  const node = element;
  const button = (action, label, className, extra = {}) => node('button', { type: 'button', className, disabled: blocked, 'data-action': action, 'data-id': request.id, ...extra }, label);
  const summary = (label, ...value) => node('div', { key: label }, node('dt', null, label), node('dd', null, ...value));
  return node(Fragment, null,
    node('div', { className: 'student-request-detail-heading' }, node('h4', { id: 'studentRequestDetailTitle' }, `${studentRequestType(request)} · ${coachName(request.coachId)}`), node('span', { className: 'student-request-status' }, studentRequestStateLabel(request, status))),
    node('p', { role: 'status', 'data-student-request-result': true }, studentRequestResult(request, status)),
    status.status === 'agreed' && resultingBooking && node('p', null, `当前预约：${resultingBooking.date} ${resultingBooking.start}–${resultingBooking.end} · ${resultingBooking.location} · $${resultingBooking.lessonPrice}`),
    node('dl', { className: 'student-request-summary' }, summary('时间', proposal.date, node('br'), `${proposal.start}–${proposal.end}`), summary('地点', proposal.location), summary('商议价格', `$${proposal.price}`), summary('当前方案', `版本 ${proposal.version} · ${requestRoleLabel(request.proposerRole)}提出`)),
    request.bookingId && status.negotiating && node('p', { className: 'student-request-original' }, `原预约：${original ? `${original.date} ${original.start}–${original.end} · $${original.lessonPrice}` : '请刷新核对原预约记录'}。双方确认前保留。`),
    node('section', { className: 'student-request-conversation', 'aria-labelledby': 'studentRequestConversationTitle' }, node('h5', { id: 'studentRequestConversationTitle' }, '交流记录'),
      node('div', { className: 'student-request-events', role: 'log', 'aria-live': 'polite', 'aria-label': '交流记录' }, entries.length ? node(ConversationEntries, { entries }) : node('p', { className: 'empty-state' }, '暂无交流记录。')),
      status.negotiating ? node('form', { key: request.id, className: 'student-request-reply', method: 'post', 'data-student-request-message': request.id }, node('label', { className: 'visually-hidden', htmlFor: 'studentRequestReply' }, '给教练的消息'), node('textarea', { id: 'studentRequestReply', name: 'message', placeholder: '输入回复…', rows: 2, required: true, maxLength: 4000, defaultValue: drafts.get(request.id) || '', ref: field => { if (field && field.value !== (drafts.get(request.id) || '')) field.value = drafts.get(request.id) || ''; } }), node('button', { type: 'submit', className: 'ghost-button', disabled: blocked }, '发送回复'))
        : drafts.get(request.id) && node('p', { className: 'student-request-unsent' }, `未发送的草稿：${drafts.get(request.id)}`)),
    node('p', { className: 'student-request-meta' }, `已确认：${(request.acceptedBy || []).map(requestRoleLabel).join('、') || '无'} · 到期：${instantLabel(request.expiresAt)}`),
    status.negotiating && node('div', { className: 'student-request-actions' }, node('div', null, button('student-request-end', '结束商议', 'student-request-text-action is-danger'), button('student-request-extend', '申请延长', 'student-request-text-action')),
      node('div', null, button('student-request-accept', accepted ? '已确认此版本' : '同意此版本', 'ghost-button', { 'data-version': proposal.version, disabled: accepted || !canAccept || blocked, 'data-version-accepted': accepted ? 'true' : undefined, 'data-request-ineligible': !accepted && !canAccept ? 'true' : undefined }), button('student-request-propose', '提出新方案', 'primary-button'))));
}
