import { h, Fragment } from '../ui/react.js';
import { renderInto, unmountFrom } from './react-view-lifecycle.js';
import { refreshLocalScheduleFacts } from "../core/scheduling-transactions.js";
import { readServiceContext, studentHasFullAccess, coaches } from '../core/config.js';
import { demoStudentIdentity } from '../core/demo-data.js';
import { readScheduleState, readProfileState, receivePublishedSchedule, publishBookingRequests } from '../core/state.js';
import { readLocalScheduleSnapshot } from '../core/data-store.js';
import { minuteOf as minutesFromTime, validRange } from '../domain/calendar-primitives.mjs';
import { isCalendarDate } from '../domain/calendar-date.mjs';
import { isValidLessonPrice } from '../domain/pricing.mjs';
import { createId } from '../core/utils-data.js';
import { applyAgreedBookingRequest } from '../core/bookings.js';
import { addBookingRequestMessage, proposeBookingRequestVersion, acceptBookingRequest, endBookingRequest, extendBookingRequest, getBookingRequestStatus, calculateRequestExpiry } from '../domain/booking-requests.mjs';
import { createStudentCommands } from './remote-actions.js';
import { mountStudentWorkflows } from './workflows.js';
import { bindStudentDialogs } from './dialogs.js';
import { renderStudentRequestFeedback } from './request-workspace-view.mjs';

export const isStudentRequestDemo = () => readServiceContext().mode === 'demo' && !readServiceContext().service && !readServiceContext().publicView && studentHasFullAccess;
const owns = request => request.demoStudentScenario === true && request.student?.email === demoStudentIdentity.email;
function receiveLocalFacts() {
  refreshLocalScheduleFacts();
  const snapshot = readLocalScheduleSnapshot(), current = readScheduleState();
  if (snapshot?.requests && JSON.stringify(snapshot.requests) !== JSON.stringify(current.bookingRequests)) {
    receivePublishedSchedule({ slots: current.publishedSlots, scheduling: current.publishedScheduling, blockedExceptions: current.publishedBlockedExceptions, requests: snapshot.requests });
  }
}

// Local transport only. Uses the same domain transitions and authoritative
// local owner/persistence as the coach demo; never creates a service session.
export function createDemoRequestTransport() {
  const fail = message => ({ ok: false, committed: false, message });
  return async function execute(type, payload) {
    if (!isStudentRequestDemo()) return fail('当前页面不是可交互的本地 Demo。');
    receiveLocalFacts();
    const all = readScheduleState().bookingRequests, now = new Date();
    const request = all.find(row => row.id === payload.requestId && owns(row));
    let next;
    if (type === 'create-request' || type === 'propose-request') {
      const coachId = type === 'create-request' ? payload.coachId : request?.coachId;
      if (!coaches.some(coach => coach.id === coachId)) return fail('请选择当前演示目录中的教练。');
      const profile = coachId && readProfileState(coachId).saved;
      const input = payload.proposal, lesson = profile?.lessonOptions?.find(row => row.id === input?.lessonId);
      if (!lesson || !input || !isCalendarDate(input.date) || !validRange(input.start, input.end) || !(new Date(`${input.date}T${input.start}`) > now) || !isValidLessonPrice(input.price) || ![...(profile.servedRinks || []), 'Zoom'].includes(input.location)) return fail('请核对教练、未来时间、地点、课程与报价。');
      const proposal = { ...input, lessonName: lesson.name, duration: minutesFromTime(input.end) - minutesFromTime(input.start) };
      if (type === 'create-request') {
        // Existing demo bookings belong to distinct fixture people; never claim them.
        if (payload.bookingId) return fail('请用真实服务申请调整已有预约；本地示例不会关联其他人的预约。');
        next = { id: createId(), demoStudentScenario: true, type: 'special-booking', coachId, student: { name: demoStudentIdentity.name, email: demoStudentIdentity.email }, status: 'negotiating', proposal: { ...proposal, version: 1 }, proposerRole: 'student', acceptedBy: ['student'], waitingFor: 'coach', createdAt: now.toISOString(), expiresAt: calculateRequestExpiry(now, proposal), events: [{ type: 'proposal-created', actorRole: 'student', proposalVersion: 1, at: now.toISOString(), demo: true }] };
        if (payload.message?.trim()) next = addBookingRequestMessage(next, 'student', demoStudentIdentity.name, payload.message.trim(), now);
      } else if (request) next = proposeBookingRequestVersion(request, proposal, 'student', now);
    } else {
      if (!request || getBookingRequestStatus(request, now) !== 'negotiating') return fail('此演示请求已结束或到期，请刷新核对。');
      if (type === 'message-request') {
        if (!payload.message?.trim() || payload.message.length > 4000) return fail('请输入不超过4000字的回复。');
        next = addBookingRequestMessage(request, 'student', demoStudentIdentity.name, payload.message.trim(), now);
      } else if (type === 'accept-request') {
        if (payload.proposalVersion !== request.proposal.version) return fail('方案版本已变化，请刷新核对。');
        next = acceptBookingRequest(request, 'student', now);
      } else if (type === 'end-request') next = endBookingRequest(request, 'student', demoStudentIdentity.name, now);
      else if (type === 'extend-request') next = extendBookingRequest(request, 'student', now);
    }
    if (!next || next === request) return fail('当前不能执行此演示操作。');
    const result = next.status === 'agreed' ? applyAgreedBookingRequest(next, now) : publishBookingRequests(type === 'create-request' ? [...all, next] : all.map(row => row.id === next.id ? next : row));
    if (!result.ok) return fail(result.message || '本地保存未完成，输入已保留。');
    return { ok: true, applied: true, committed: true, operation: { command: { id: createId(), type } }, data: { result: { requestId: next.id, externalNotification: false, demo: true } } };
  };
}

export function mountStudentDemoRequests(scope, root = document) {
  scope.add(() => { const node = root.querySelector('#studentRequestFeedback'); if (node) unmountFrom(node); });
  if (!isStudentRequestDemo()) return;
  const localView = {}, execute = createDemoRequestTransport();
  const commands = createStudentCommands({ execute, readSession: () => localView, identityCurrent: isStudentRequestDemo, retry: async () => ({ ok: false, message: '本地操作请刷新后重试。' }), refresh: async () => { receiveLocalFacts(); return { ok: true, applied: true }; } });
  const projection = () => ({ actorId: 'local-demo-student', data: { coachProfiles: Object.fromEntries(coaches.map(coach => { const profile = readProfileState(coach.id).saved; return [coach.id, { ...profile, name: profile.name || coach.name }]; })), slots: readScheduleState().publishedSlots, bookingRequests: readScheduleState().bookingRequests.filter(owns), waitlist: [] } });
  const records = root.querySelector('#studentServiceRecords'); records.hidden = false;
  const hiddenSections = [...records.querySelectorAll('details')]; hiddenSections.forEach(section => { section.hidden = true; });
  let workflows;
  function changed() {
    const state = commands.read();
    renderInto(root.querySelector('#studentRequestFeedback'), renderStudentRequestFeedback(state));
    for (const button of root.querySelectorAll('#studentRequests button[data-action], #studentRequests form button[type="submit"], #studentRequestForm button[type="submit"]')) button.disabled = state.blocked || button.dataset.versionAccepted === 'true' || button.dataset.requestIneligible === 'true';
    let feedback = root.querySelector('#studentRequestForm [data-demo-operation-feedback]');
    if (!feedback) { feedback = root.createElement('p'); feedback.dataset.demoOperationFeedback = ''; feedback.setAttribute('role', 'status'); root.querySelector('#studentRequestForm .dialog-heading').after(feedback); scope.add(() => { if (unmountFrom(feedback) !== false) feedback.remove(); }); }
    feedback.hidden = !state.busy && !state.last;
    renderInto(feedback, h(Fragment, null, state.message, state.last && !state.busy && h('button', { type: 'button', 'data-student-service': 'refresh' }, '刷新并保留输入')));
  }
  scope.add(commands.mount({ changed, projected() { workflows?.captureDrafts(); workflows?.render(); } }));
  workflows = mountStudentWorkflows(scope, root, { commands, projection, demo: true });
  bindStudentDialogs(scope, root);
  scope.listen(root, 'student-dialog-open', changed);
  scope.listen(root, 'click', event => { if (event.target.closest('[data-student-service="refresh"]')) void commands.refresh(); });
  scope.listen(root.defaultView, 'storage', () => { workflows.captureDrafts(); void commands.refresh(); });
  scope.add(() => { records.hidden = true; hiddenSections.forEach(section => { section.hidden = false; }); });
  return workflows;
}
