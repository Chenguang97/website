import { isCalendarDate } from "./calendar-date.mjs";
import { minuteOf, timeOf, validRange } from "./calendar-primitives.mjs";

// Sessions are individual admission windows, never a union of adjacent ranges.
// Capacity describes the rink session; it is not private-lesson capacity.
export function matchingFreestyleSessions(candidate, sessions, rinks) {
  if (candidate.location === "Zoom") return [];
  if (!isCalendarDate(candidate.date) || !validRange(candidate.start, candidate.end)) return [];
  const rinkIds = new Set(rinks.filter(rink => rink.name === candidate.location && rink.active !== false).map(rink => rink.id));
  const from = minuteOf(candidate.start), until = minuteOf(candidate.end);
  return sessions.filter(session => rinkIds.has(session.rinkId)
    && session.active !== false && session.date === candidate.date
    && validRange(session.start, session.end)
    && minuteOf(session.start) <= from && minuteOf(session.end) >= until);
}

export function freestyleEligibility(candidate, sessions = [], rinks = []) {
  const matches = matchingFreestyleSessions(candidate, sessions, rinks);
  return { allowed: candidate.location === "Zoom" || matches.length > 0, matches };
}

// Keep each admission boundary even when windows touch/overlap. The caller
// still checks a complete lesson; these fragments are not unionable capacity.
export function intersectFreestyleAvailability(supply, sessions = [], rinks = []) {
  if (supply.location === "Zoom") return [{ ...supply }];
  if (!isCalendarDate(supply.date) || !validRange(supply.start, supply.end)) return [];
  return sessions.flatMap(session => {
    const start = Math.max(minuteOf(supply.start), minuteOf(session.start));
    const end = Math.min(minuteOf(supply.end), minuteOf(session.end));
    if (!(end > start)) return [];
    const part = { ...supply, start: timeOf(start), end: timeOf(end) };
    return matchingFreestyleSessions(part, [session], rinks).length
      ? [{ ...part, sessionId: session.id }] : [];
  });
}
