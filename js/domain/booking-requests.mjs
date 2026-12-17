export const bookingRequestDurationMs = 3 * 24 * 60 * 60 * 1000;

export const bookingRequestStatuses = Object.freeze({
  negotiating: "negotiating",
  agreed: "agreed",
  expired: "expired",
  ended: "ended",
});

export function getProposalStart(proposal, resolveInstant) {
  if (resolveInstant) return resolveInstant(proposal?.date, proposal?.start);
  return new Date(`${proposal?.date || ""}T${proposal?.start || ""}`);
}

export function calculateRequestExpiry(from, proposal, resolveInstant) {
  const extendedUntil = new Date(new Date(from).getTime() + bookingRequestDurationMs);
  const lessonStart = getProposalStart(proposal, resolveInstant);
  return new Date(Math.min(extendedUntil.getTime(), lessonStart.getTime())).toISOString();
}

export function getBookingRequestStatus(request, now = new Date()) {
  if (request.status !== bookingRequestStatuses.negotiating) return request.status;
  return new Date(request.expiresAt) <= now ? bookingRequestStatuses.expired : request.status;
}

export function requestNeedsActionFrom(request, role, now = new Date()) {
  return getBookingRequestStatus(request, now) === bookingRequestStatuses.negotiating
    && request.waitingFor === role;
}

export function getPendingBookingRequests(requests, role, coachId, now = new Date()) {
  return requests.filter((request) => request.coachId === coachId && requestNeedsActionFrom(request, role, now));
}

export function expireBookingRequest(request, now = new Date()) {
  if (getBookingRequestStatus(request, now) !== bookingRequestStatuses.expired || request.status === bookingRequestStatuses.expired) return request;
  return {
    ...request,
    status: bookingRequestStatuses.expired,
    waitingFor: null,
    expiredAt: now.toISOString(),
    events: [...(request.events || []), { type: "request-expired", at: now.toISOString(), demo: true }],
  };
}

export function extendBookingRequest(request, actorRole, now = new Date(), resolveInstant) {
  if (getBookingRequestStatus(request, now) !== bookingRequestStatuses.negotiating) return request;
  return {
    ...request,
    expiresAt: calculateRequestExpiry(now, request.proposal, resolveInstant),
    events: [...(request.events || []), {
      type: "request-extended",
      actorRole,
      at: now.toISOString(),
      demo: true,
    }],
  };
}

export function addBookingRequestMessage(request, actorRole, actorName, message, now = new Date()) {
  if (getBookingRequestStatus(request, now) !== bookingRequestStatuses.negotiating) return request;
  const normalizedMessage = String(message || "").trim();
  if (!normalizedMessage) return request;
  return {
    ...request,
    waitingFor: actorRole === "coach" ? "student" : "coach",
    events: [...(request.events || []), {
      type: "message",
      actorRole,
      actorName,
      message: normalizedMessage,
      at: now.toISOString(),
    }],
  };
}

export function proposeBookingRequestVersion(request, proposal, actorRole, now = new Date(), resolveInstant) {
  const otherRole = actorRole === "coach" ? "student" : "coach";
  return {
    ...request,
    status: bookingRequestStatuses.negotiating,
    proposal: { ...proposal, version: Number(request.proposal?.version || 0) + 1 },
    proposerRole: actorRole,
    acceptedBy: [actorRole],
    waitingFor: otherRole,
    expiresAt: calculateRequestExpiry(now, proposal, resolveInstant),
    events: [...(request.events || []), {
      type: "proposal-created",
      actorRole,
      proposalVersion: Number(request.proposal?.version || 0) + 1,
      at: now.toISOString(),
      demo: true,
    }],
  };
}

// Conversation replies move waitingFor, but do not revoke proposal consent.
// Legacy records without proposerRole retain their original turn-based rule.
export function canAcceptBookingRequest(request, actorRole, now = new Date()) {
  if (!['student', 'coach'].includes(actorRole)
    || getBookingRequestStatus(request, now) !== bookingRequestStatuses.negotiating
    || (request.acceptedBy || []).includes(actorRole)) return false;
  return ['student', 'coach'].includes(request.proposerRole)
    ? request.proposerRole !== actorRole : request.waitingFor === actorRole;
}

export function acceptBookingRequest(request, actorRole, now = new Date()) {
  if (!canAcceptBookingRequest(request, actorRole, now)) return request;
  return {
    ...request,
    status: bookingRequestStatuses.agreed,
    waitingFor: null,
    acceptedBy: [...new Set([...(request.acceptedBy || []), actorRole])],
    agreedAt: now.toISOString(),
    events: [...(request.events || []), {
      type: "proposal-accepted",
      actorRole,
      proposalVersion: request.proposal.version,
      at: now.toISOString(),
      demo: true,
    }],
  };
}

export function endBookingRequest(request, actorRole, actorName, now = new Date()) {
  if (getBookingRequestStatus(request, now) !== bookingRequestStatuses.negotiating) return request;
  return {
    ...request,
    status: bookingRequestStatuses.ended,
    waitingFor: null,
    endedBy: { role: actorRole, name: actorName },
    endedAt: now.toISOString(),
    events: [...(request.events || []), {
      type: "request-ended",
      actorRole,
      actorName,
      at: now.toISOString(),
      demo: true,
    }],
  };
}

// Last time either party moved the negotiation forward (a message or a new
// proposal); used for "recently updated" ordering and record timestamps.
export function bookingRequestActivityTime(request) {
  return (request.events || []).filter(event => event.type === "message" || event.type === "proposal-created").at(-1)?.at || request.createdAt || "";
}

export function bookingRequestTerminalTime(request) {
  return request.agreedAt || request.expiredAt || request.endedAt || request.events?.at(-1)?.at || request.createdAt || "";
}

// Shared list order for both roles. Open requests waiting on `role` come
// first, then those waiting on the other party; each group is newest first.
// Finished requests belong to history, ordered by when they finished.
export function sortOpenBookingRequests(requests, role) {
  const rank = request => request.waitingFor === role ? 0 : 1;
  return [...requests].sort((a, b) => rank(a) - rank(b)
    || String(bookingRequestActivityTime(b)).localeCompare(String(bookingRequestActivityTime(a))));
}

export function sortBookingRequestHistory(requests) {
  return [...requests].sort((a, b) => String(bookingRequestTerminalTime(b)).localeCompare(String(bookingRequestTerminalTime(a))));
}
