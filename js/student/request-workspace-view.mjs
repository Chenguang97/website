import { canAcceptBookingRequest } from "../domain/booking-requests.mjs";
import { studentRequestStatus, studentRequestType, studentRequestResult, requestRoleLabel, requestEventLabel } from './workflow-view.mjs';
import { escapeHtml as h, escapeAttribute as a } from '../ui/safe-html.mjs';

export function renderStudentRequestFeedback(state) {
  if (!state.message || (!state.busy && !state.last)) return '';
  return `<span>${h(state.message)}</span>${state.last && !state.busy ? `<button type="button" class="ghost-button" data-student-service="refresh">刷新与同步</button>${state.last.committed === 'unknown' && state.last.operation ? '<button type="button" class="ghost-button" data-student-service="retry">重试原请求</button>' : ''}` : ''}`;
}

// Student presentation of the same record → proposal → conversation pattern
// used by the coach workspace. Commands and request state remain in workflows.
export function renderStudentRequestWorkspace({ requests, selectedId, data, coachName, instantLabel, drafts, blocked }) {
  if (!requests.length) return '<p class="empty-state">暂无约课请求。</p>';
  const selected = requests.find(request => request.id === selectedId) || requests[0];
  const records = requests.map(request => {
    const status = studentRequestStatus(request), proposal = request.proposal || {};
    const waiting = status.negotiating ? request.waitingFor === 'student' ? '等我回应' : '等待教练' : status.label;
    return `<button type="button" class="student-request-record ${request.id === selected.id ? 'is-selected' : ''}"
      data-student-request-select="${a(request.id)}" data-student-request="${a(request.id)}" aria-pressed="${request.id === selected.id}" aria-controls="studentRequestDetail">
      <span class="student-request-record-heading"><strong>${h(coachName(request.coachId))}</strong><span>${h(waiting)}</span></span>
      <span>${h(studentRequestType(request))} · ${h(proposal.date)} · ${h(proposal.start)}–${h(proposal.end)}</span>
      <span>${h(proposal.location)} · ${h(status.label)}</span>
    </button>`;
  }).join('');
  return `<div class="student-request-workspace"><aside class="student-request-master" aria-label="商议记录">${records}</aside>
    <section id="studentRequestDetail" class="student-request-detail" aria-labelledby="studentRequestDetailTitle" data-student-request-detail="${a(selected.id)}">
      ${renderDetail(selected, { data, coachName, instantLabel, drafts, blocked })}
    </section></div>`;
}

function renderDetail(request, { data, coachName, instantLabel, drafts, blocked }) {
  const proposal = request.proposal || {}, status = studentRequestStatus(request);
  const original = data.slots?.find(slot => slot.id === request.bookingId);
  const resultingBooking = data.slots?.find(slot => slot.specialRequestId === request.id && slot.booked && slot.status !== 'Cancelled');
  const accepted = request.acceptedBy?.includes('student');
  const canAccept = canAcceptBookingRequest(request, 'student');
  const messages = [...(request.events || [])];
  if (request.note) messages.unshift({ type: 'message', actorRole: request.proposerRole || 'student', message: request.note, at: request.createdAt });
  const events = messages.map(event => {
    const time = event.at ? `<time datetime="${a(event.at)}" title="${a(instantLabel(event.at))}">${h(instantLabel(event.at, true))}</time>` : '';
    if (event.type !== 'message') return `<p class="student-request-system-event">${time}<span>${h(requestRoleLabel(event.actorRole))} · ${h(requestEventLabel(event.type))}${event.message ? `：${h(event.message)}` : ''}</span></p>`;
    const own = event.actorRole === 'student';
    const actor = own ? '我' : event.actorName || (event.actorRole === 'coach' ? coachName(request.coachId) : requestRoleLabel(event.actorRole));
    return `<div class="student-request-message ${own ? 'is-self' : ''}"><span class="student-request-avatar" aria-hidden="true">${h(actor.slice(0, 1))}</span>
      <div><p><strong>${h(actor)}</strong>${time}</p><span>${h(event.message || '')}</span></div></div>`;
  }).join('') || '<p class="empty-state">暂无交流记录。</p>';
  return `<div class="student-request-detail-heading"><h4 id="studentRequestDetailTitle">${h(studentRequestType(request))} · ${h(coachName(request.coachId))}</h4><span class="student-request-status">${h(status.label)}</span></div>
    <p role="status" data-student-request-result>${h(studentRequestResult(request, status))}</p>
    ${status.status === 'agreed' && resultingBooking ? `<p>当前预约：${h(resultingBooking.date)} ${h(resultingBooking.start)}–${h(resultingBooking.end)} · ${h(resultingBooking.location)} · $${h(resultingBooking.lessonPrice)}</p>` : ''}
    <dl class="student-request-summary"><div><dt>时间</dt><dd>${h(proposal.date)}<br>${h(proposal.start)}–${h(proposal.end)}</dd></div><div><dt>地点</dt><dd>${h(proposal.location)}</dd></div>
      <div><dt>商议价格</dt><dd>$${h(proposal.price)}</dd></div><div><dt>当前方案</dt><dd>版本 ${h(proposal.version)} · ${h(status.negotiating ? `${requestRoleLabel(request.proposerRole)}提出` : status.label)}</dd></div></dl>
    ${request.bookingId && status.negotiating ? `<p class="student-request-original">原预约：${original ? `${h(original.date)} ${h(original.start)}–${h(original.end)} · $${h(original.lessonPrice)}` : '请刷新核对原预约记录'}。双方确认前保留。</p>` : ''}
    <section class="student-request-conversation" aria-labelledby="studentRequestConversationTitle"><h5 id="studentRequestConversationTitle">交流记录</h5>
      <div class="student-request-events" role="log" aria-live="polite" aria-label="交流记录">${events}</div>
      ${status.negotiating ? `<form class="student-request-reply" method="post" data-student-request-message="${a(request.id)}"><label class="visually-hidden" for="studentRequestReply">给教练的消息</label><textarea id="studentRequestReply" name="message" placeholder="输入回复…" rows="2" required maxlength="4000">${h(drafts.get(request.id) || '')}</textarea><button type="submit" class="ghost-button" ${blocked ? 'disabled' : ''}>发送回复</button></form>` : `${drafts.get(request.id) ? `<p class="student-request-unsent">未发送的草稿：${h(drafts.get(request.id))}</p>` : ''}`}
    </section>
    <p class="student-request-meta">已确认：${h((request.acceptedBy || []).map(requestRoleLabel).join('、') || '无')} · 到期：${h(instantLabel(request.expiresAt))}</p>
    ${status.negotiating ? `<div class="student-request-actions"><div><button class="student-request-text-action is-danger" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-end" data-id="${a(request.id)}">结束商议</button><button class="student-request-text-action" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-extend" data-id="${a(request.id)}">申请延长</button></div>
      <div><button class="ghost-button" type="button" data-action="student-request-accept" data-id="${a(request.id)}" data-version="${a(proposal.version)}" ${accepted ? 'disabled data-version-accepted="true"' : !canAccept ? 'disabled data-request-ineligible="true"' : blocked ? 'disabled' : ''}>${accepted ? '已确认此版本' : '同意此版本'}</button><button class="primary-button" type="button" ${blocked ? 'disabled' : ''} data-action="student-request-propose" data-id="${a(request.id)}">提出新方案</button></div></div>` : ''}`;
}
