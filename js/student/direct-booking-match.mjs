// Mirrors the server's booking note limit (server/product/booking-commands.mjs).
export const bookingNoteMaxLength = 2000;

// Pure rule: a new special request whose coach, date, time, location, lesson
// and price equal a currently open offer can be booked directly instead.
// A different price is a genuine negotiation and never matches; a message
// (extra note) does not affect the match and is carried into the booking.
export function findDirectBookingOffer(offers, proposal) {
  const price = Number(proposal?.price);
  if (!proposal || !Number.isFinite(price)) return null;
  return (offers || []).find((offer) => offer.coachId === proposal.coachId
    && offer.date === proposal.date
    && offer.start === proposal.start
    && offer.end === proposal.end
    && offer.location === proposal.location
    && offer.lessonId === proposal.lessonId
    && Number(offer.price) === price) || null;
}
