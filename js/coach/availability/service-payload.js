import { isCancelledBooking } from '../../domain/scheduling.mjs';
import { captureProductClock } from '../../core/product-clock.js';

// One transport projection, not a second scheduling rule engine. The server is
// authoritative at the time boundary and preserves already-started facts.
export function buildCoachAvailabilityPayload(snapshot, coachId, config, clock = captureProductClock()) {
  const minute = clock.now.getHours() * 60 + clock.now.getMinutes() + (clock.now.getSeconds() ? 1 : 0);
  const future = row => row.date > clock.today || row.date === clock.today && (!row.start || Number(row.start.slice(0, 2)) * 60 + Number(row.start.slice(3)) >= minute);
  const ownFuture = row => row.coachId === coachId && future(row);
  const select = (row, fields) => Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
  const openSlots = snapshot.slots.filter(row => ownFuture(row) && !row.booked && !isCancelledBooking(row))
    .map(row => select(row, ['id', 'date', 'start', 'end', 'location', 'note', 'planningSource']));
  const planning = Object.fromEntries(['locks', 'blocks', 'templates', 'dateOverrides'].map(key => [key,
    snapshot.scheduling[key].filter(row => row.coachId === coachId && (key === 'templates' && !row.date || future(row)))
      .map(row => ({ ...row })),
  ]));
  const blockedExceptions = snapshot.blockedExceptions.filter(ownFuture)
    .map(row => select(row, ['id', 'date', 'start', 'end', 'note', 'reason']));
  const editingScope = snapshot.scheduling.editingScopes?.[coachId];
  const weeklyEditingScope = snapshot.scheduling.weeklyEditingScopes?.[coachId];
  return { coachId, openSlots, config, planning, blockedExceptions, ...(editingScope ? { editingScope: { ...editingScope } } : {}),
    ...(weeklyEditingScope ? { weeklyEditingScope: { ...weeklyEditingScope } } : {}) };
}
