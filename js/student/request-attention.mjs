import { studentRequestStatus } from './workflow-view.mjs';

// What the student has not yet looked at in "我的请求". Pure rules: the seen
// marks are passed in and returned, never read from storage here.
//
// A seen mark records, per open request, the latest coach-side activity the
// student had in front of them when the request tab was viewed. An open
// negotiation counts as unread while it has never been viewed, or once the
// coach side (coach, admin, system) has acted after that mark. Finished
// requests (agreed, ended, expired) leave the count.

const time = value => { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : 0; };

export function coachSideActivityTime(request) {
  return (request.events || []).reduce((latest, event) => event.actorRole && event.actorRole !== 'student' ? Math.max(latest, time(event.at)) : latest, 0);
}

const openRequests = (requests, now) => (requests || []).filter(request => studentRequestStatus(request, now).negotiating);

export function summarizeStudentRequestAttention(requests, seen = {}, now = Date.now()) {
  const open = openRequests(requests, now);
  const isUnread = request => !Object.prototype.hasOwnProperty.call(seen, request.id) || coachSideActivityTime(request) > seen[request.id];
  return {
    open: open.length,
    awaitingStudent: open.filter(request => request.waitingFor === 'student').length,
    unread: open.filter(isUnread).length,
  };
}

// Viewing marks every open request; marks for requests that are no longer
// open are dropped so the record stays bounded.
export function markStudentRequestsSeen(requests, now = Date.now()) {
  return Object.fromEntries(openRequests(requests, now).map(request => [request.id, coachSideActivityTime(request)]));
}
