import { canAcceptBookingRequest, sortBookingRequestHistory, sortOpenBookingRequests } from "../domain/booking-requests.mjs";
import { studentRequestStatus, studentRequestStateLabel, studentRequestType, studentRequestResult, requestRoleLabel, requestEventLabel } from './workflow-view.mjs';
import { escapeHtml as h, escapeAttribute as a } from '../ui/safe-html.mjs';
import { renderConversationEntries } from '../ui/conversation-view.mjs';

export function renderStudentRequestFeedback(state) {
  if (!state.message || (!state.busy && !state.last)) return '';
  return `<span>${h(state.message)}</span>${state.last && !state.busy ? `<button type="button" class="ghost-button" data-student-service="refresh">刷新与同步</button>${state.last.committed === 'unknown' && state.last.operation ? '<button type="button" class="ghost-button" data-student-service="retry">重试原请求</button>' : ''}` : ''}`;
}

// Student presentation of the same record → proposal → conversation pattern
// used by the coach workspace. Commands and request state remain in workflows.
export function renderStudentRequestWorkspace({ requests, selectedId, data, coachName, instantLabel, drafts, blocked, historyOpen = false, selectedWasInHistory = false }) {
  if (!requests.length) return '<p class="empty-state">暂无约课请求。</p>';
  const { open, history } = orderStudentRequests(requests);
  const selected = requests.find(request => request.id === selectedId) || open[0] || history[0];
  const showHistory = historyOpen || (history.includes(selected) && !selectedWasInHistory);
  const record = request => {
    const status = studentRequestStatus(request), proposal = request.proposal || {};
    return `<button type="button" class="student-request-record ${request.id === selected.id ? 'is-selected' : ''} ${status.negotiating && request.waitingFor === 'student' ? 'needs-response' : ''}"
      data-student-request-select="${a(request.id)}" data-student-request="${a(request.id)}" aria-pressed="${request.id === selected.id}" aria-controls="studentRequestDetail">
      <span class="student-request-record-heading"><strong>${h(coachName(request.coachId))}</strong><span>${h(studentRequestStateLabel(request, status))}</span></span>
      <span>${h(studentRequestType(request))} · ${h(proposal.date)} · ${h(proposal.start)}–${h(proposal.end)}</span>
      <span>${h(proposal.location)}</span>
    </button>`;
  };
  const openRecords = open.map(record).join('') || '<p class="empty-state">暂无进行中的商议。</p>';
  const historySection = history.length ? `<details class="request-history" data-student-request-history ${showHistory ? 'open' : ''}>
      <summary><span class="request-history-title">历史请求</span><span class="student-request-history-count" aria-label="${history.length} 个历史请求">${history.length}</span><svg class="control-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg></summary>
      <div class="request-history-list">${history.map(record).join('')}</div>
    </details>` : '';
  return `<div class="student-request-workspace"><aside class="student-request-master" aria-label="商议记录">${openRecords}${historySection}</aside>
    <section id="studentRequestDetail" class="student-request-detail" aria-labelledby="studentRequestDetailTitle" data-student-request-detail="${a(selected.id)}">
      ${renderDetail(selected, { data, coachName, instantLabel, drafts, blocked })}
    </section></div>`;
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
  const events = renderConversationEntries(messages.map(event => {
    const time = event.at ? { at: event.at, timeLabel: instantLabel(event.at, true), timeTitle: instantLabel(event.at) } : {};
    if (event.type !== 'message') return { kind: 'system', className: 'student-request-system-event', text: `${requestRoleLabel(event.actorRole)} · ${requestEventLabel(event.type)}${event.message ? `：${event.message}` : ''}`, ...time };
    const own = event.actorRole === 'student';
    return { kind: 'message', own, name: own ? '我' : event.actorName || (event.actorRole === 'coach' ? coachName(request.coachId) : requestRoleLabel(event.actorRole)), text: event.message || '', ...time };
  })) || '<p class="empty-state">暂无交流记录。</p>';
  return `<div class="student-request-detail-heading"><h4 id="studentRequestDetailTitle">${h(studentRequestType(request))} · ${h(coachName(request.coachId))}</h4><span class="student-request-status">${h(studentRequestStateLabel(request, status))}</span></div>
    <p role="status" data-student-request-result>${h(studentRequestResult(request, status))}</p>
    ${status.status === 'agreed' && resultingBooking ? `<p>当前预约：${h(resultingBooking.date)} ${h(resultingBooking.start)}–${h(resultingBooking.end)} · ${h(resultingBooking.location)} · $${h(resultingBooking.lessonPrice)}</p>` : ''}
    <dl class="student-request-summary"><div><dt>时间</dt><dd>${h(proposal.date)}<br>${h(proposal.start)}–${h(proposal.end)}</dd></div><div><dt>地点</dt><dd>${h(proposal.location)}</dd></div>
      <div><dt>商议价格</dt><dd>$${h(proposal.price)}</dd></div><div><dt>当前方案</dt><dd>版本 ${h(proposal.version)} · ${h(requestRoleLabel(request.proposerRole))}提出</dd></div></dl>
    ${request.bookingId && status.negotiating ? `<p class="student-request-original">原预约：${original ? `${h(original.date)} ${h(original.start)}–${h(original.end)} · $${h(original.lessonPrice)}` : '请刷新核对原预约记录'}。双方确认前保留。</p>` : ''}
    <section class="student-request-conversation" aria-labelledby="studentRequestConversationTitle"><h5 id="studentRequestConversationTitle">交流记录</h5>
      <div class="student-request-events" role="log" aria-live="polite" aria-label="交流记录">${events}</div>
      ${status.negotiating ? `<form class="student-request-reply" method="post" data-student-request-message="${a(request.id)}"><label class="visually-hidden" for="studentRequestReply">给教练的消息</label><textarea id="studentRequestReply" name="message" placeholder="输入回复…" rows="2" required maxlength="4000">${h(drafts.get(request.id) || '')}</textarea><button type="submit" class="ghost-button" ${blocked ? 'disabled' : ''}>发送回复</button></form>` : `${drafts.get(request.id) ? `<p class="student-request-unsent">未发送的草稿：${h(drafts.get(request.id))}</p>` : ''}`}
    </section>
    <p class="student-request-meta">已确认：${h((request.acceptedBy || []).map(requestRoleLabel).join('、') || '无')} · 到期：${h(instantLabel(request.expiresAt))}</p>
    ${status.negotiating ? `<div class="student-request-actions"><div><button class="student-request-text-action is-danger" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-end" data-id="${a(request.id)}">结束商议</button><button class="student-request-text-action" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-extend" data-id="${a(request.id)}">申请延长</button></div>
      <div><button class="ghost-button" type="button" data-action="student-request-accept" data-id="${a(request.id)}" data-version="${a(proposal.version)}" ${accepted ? 'disabled data-version-accepted="true"' : !canAccept ? 'disabled data-request-ineligible="true"' : blocked ? 'disabled' : ''}>${accepted ? '已确认此版本' : '同意此版本'}</button><button class="primary-button" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-propose" data-id="${a(request.id)}">提出新方案</button></div></div>` : ''}`;
}
