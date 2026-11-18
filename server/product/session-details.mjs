// Allowlisted admission metadata only. No selection, reservation or capacity
// promise is implied by listing multiple individually matching sessions.
export function sessionOfferDetails(matches, location) {
  return {
    matchingSessions: matches.map(session => ({
      sessionId: session.id,
      name: session.name || session.title || "",
      start: session.start,
      end: session.end,
      rinkId: session.rinkId,
      ticketPrice: session.price === undefined ? null : session.price,
    })),
    iceTicketIncluded: false,
    iceTicketRequired: location !== "Zoom",
  };
}
