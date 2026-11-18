import { escapeHtml } from '../ui/safe-html.mjs';

// Presentation of authoritative DTO metadata only. No local matching, purchase
// choice, availability check or arithmetic combining ice tickets with lessons.
export function offerSessionsHtml(offer) {
  if (!offer || offer.location === 'Zoom' || !Array.isArray(offer.matchingSessions) || !offer.matchingSessions.length) return '';
  const sessions = offer.matchingSessions.map((session) => {
    const price = session.ticketPrice === null || session.ticketPrice === undefined
      ? '' : ` · 冰票价格：$${escapeHtml(session.ticketPrice)}`;
    return `<span class="student-offer-session">${escapeHtml(session.name)} · ${escapeHtml(session.start)}–${escapeHtml(session.end)}${price}</span>`;
  }).join('');
  return `<span class="student-offer-sessions"><strong>对应 Freestyle 场次</strong>${sessions}${offer.iceTicketIncluded === false ? '<span>课费不含冰票，冰票另购。</span>' : ''}</span>`;
}
