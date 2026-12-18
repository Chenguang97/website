import { h } from '../ui/react.js';

// Authoritative DTO presentation only; no ticket/lesson arithmetic or matching.
export function offerSessionsView(offer) {
  if (!offer || offer.location === 'Zoom' || !Array.isArray(offer.matchingSessions) || !offer.matchingSessions.length) return null;
  return h('span', { className: 'student-offer-sessions' }, h('strong', null, '对应 Freestyle 场次'),
    offer.matchingSessions.map((session, index) => h('span', { key: index, className: 'student-offer-session' }, `${session.name} · ${session.start}–${session.end}${session.ticketPrice == null ? '' : ` · 冰票价格：$${session.ticketPrice}`}`)),
    offer.iceTicketIncluded === false && h('span', null, '课费不含冰票，冰票另购。'));
}
