import { availabilityClosuresOn, isAvailabilityClosure } from './availability-closures.mjs';
import { createAvailabilityDraft, setAvailabilityOverlay, projectAvailabilityDraft, revealAvailabilityUnderOverlay } from './availability-draft.mjs';
import { underlyingAvailabilitySupply, weeklyAvailabilityTimetable, weekdayOf } from './availability-timetable.mjs';
import { subtractAvailability, availabilityRangesOverlap } from './availability-ranges.mjs';

const copy = value => JSON.parse(JSON.stringify(value));
const intersects = (a, b) => a.coachId === b.coachId && availabilityRangesOverlap(a, b);
const subtract = (ranges, cuts) => ranges.flatMap(range => subtractAvailability(range, cuts.filter(cut => cut.coachId === range.coachId)));
const clip = (range, cut) => ({ ...range, start: range.start < cut.start ? cut.start : range.start, end: range.end > cut.end ? cut.end : range.end });

// Capture supply, including the source consumed by immutable bookings. Published
// manual exceptions are overlays over their weekly source, not a new weekly rule.
export function captureAvailabilityModel(slots, planning, blocked) {
  let base = [];
  for (const coachId of new Set([...slots, ...planning.dateOverrides].map(item => item.coachId))) {
    base.push(...underlyingAvailabilitySupply(slots, { ...planning, dateOverrides: [] }, blocked, coachId, '0000-01-01', '9999-12-31'));
    const manual = planning.dateOverrides.filter(item => item.coachId === coachId && item.source === 'manual' && item.start && item.end);
    for (const item of manual) {
      const week = weeklyAvailabilityTimetable(slots, planning, coachId, item.date);
      const weekly = week.filter(range => range.weekday === weekdayOf(item.date)).map(range => ({ ...range, coachId, date: item.date, booked: false }));
      if (weekly.length) base = [...subtract(base, [item]), ...weekly.filter(range => intersects(range, item)).map(range => clip(range, item))];
    }
  }
  let model = createAvailabilityDraft(base);
  planning.dateOverrides.forEach((item, index) => {
    if (isAvailabilityClosure(item) || !item.start || !item.end || !item.location) return;
    model = setAvailabilityOverlay(model, { id: `published:${item.id || index}`, cuts: item.location === 'Unavailable' ? [item] : [], ranges: item.location === 'Unavailable' || item.kind === 'rest' ? [] : [{ ...item, booked: false }], provenance: { kind: item.source || 'date-override', sourceIds: [item.id].filter(Boolean) } });
  });
  return constrainAvailabilityModel(model, planning);
}

// Derived masks are rebuilt from persisted instructions; they are never a
// second supply history and cannot be covered by a later optimizer overlay.
export function constrainAvailabilityModel(model, planning) {
  const overlays = model.overlays.filter(item => item.provenance?.kind !== 'calendar-closure');
  if (!(planning.dateOverrides || []).some(isAvailabilityClosure)) return overlays.length === model.overlays.length ? model : { base: model.base, overlays };
  const dates = new Map();
  for (const row of [...model.base, ...overlays.flatMap(item => item.ranges)]) {
    if (!dates.has(row.coachId)) dates.set(row.coachId, new Set());
    dates.get(row.coachId).add(row.date);
  }
  const cuts = [...dates].flatMap(([coachId, values]) => [...values].flatMap(date => availabilityClosuresOn(planning, coachId, date)));
  return { base: model.base, overlays: cuts.length ? [...overlays, { id: 'persistent-calendar-closures', cuts, ranges: [], provenance: { kind: 'calendar-closure' } }] : overlays };
}

export function availabilitySourceOverlays(model, removals) {
  return [...new Set(projectAvailabilityDraft(model).filter(({ range }) => removals.some(source => source.location === range.location && intersects(range, source))).map(entry => entry.provenance.overlayId).filter(Boolean))];
}
export function availabilityRestoration(model, removals) {
  return availabilitySourceOverlays(model, removals).flatMap(id => revealAvailabilityUnderOverlay(model, id, removals));
}

export function recordAvailabilityPlan(model, { id, removed, added, restoreUnderlying = false, restoration = [], sourceRemovals = removed, provenance }) {
  const sourceEntries = projectAvailabilityDraft(model).filter(({ range }) => sourceRemovals.some(source => source.location === range.location && intersects(range, source)));
  const sourceIds = [...new Set(sourceEntries.map(entry => entry.provenance.overlayId))];
  const previous = sourceIds.length === 1 && sourceIds[0] ? model.overlays.find(item => item.id === sourceIds[0]) : null;
  const primary = added.flatMap(range => subtractAvailability(range, restoration.filter(item => item.coachId === range.coachId && item.location === range.location)));
  const cuts = subtract(removed, primary);
  if (previous) {
    const extraCuts = restoreUnderlying ? [] : cuts;
    const overlay = { ...previous, cuts: [...previous.cuts, ...copy(extraCuts)], ranges: [...subtract(previous.ranges, removed), ...copy(primary)], provenance: { ...previous.provenance, ...copy(provenance) } };
    return { base: model.base, overlays: model.overlays.map(item => item.id === previous.id ? overlay : item) };
  }
  return setAvailabilityOverlay(model, { id, cuts, ranges: primary, provenance });
}

// Booking facts do not erase hidden supply. Rebase published underlying records;
// keep all local layer identities/cuts, so undo retention never affects recovery.
export function rebaseAvailabilityModel(model, previous, next) {
  const old = captureAvailabilityModel(previous.slots, previous.planning, previous.blocked);
  const current = captureAvailabilityModel(next.slots, next.planning, next.blocked);
  const key = item => JSON.stringify([item.id || '', item.coachId, item.date, item.start, item.end, item.location]);
  const oldIds = new Set(old.base.map(key));
  const newIds = new Set(current.base.map(key));
  const local = model.base.filter(item => !oldIds.has(key(item)));
  const oldOverlays = new Map(old.overlays.map(item => [item.id, item]));
  const nextOverlays = new Map(current.overlays.map(item => [item.id, item]));
  const retained = model.overlays.flatMap(item => {
    if (JSON.stringify(item) !== JSON.stringify(oldOverlays.get(item.id))) return [item];
    return nextOverlays.has(item.id) ? [nextOverlays.get(item.id)] : [];
  });
  const ids = new Set(retained.map(item => item.id));
  const overlays = [...current.overlays.filter(item => !oldOverlays.has(item.id) && !ids.has(item.id)), ...retained];
  return { base: [...current.base, ...local.filter(item => !newIds.has(key(item)))], overlays };
}

// Blocked exceptions constrain the projection; adding one must not erase an
// existing hidden layer. When a prior block shrinks/disappears, capture only
// newly exposed supply that is absent from both the base and current overlays.
export function revealUnblockedSupply(model, { slots, planning, blocked, previousBlocked }) {
  const additions = [];
  const coverage = [...model.base, ...model.overlays.flatMap(item => item.ranges)];
  for (const coachId of new Set(previousBlocked.map(item => item.coachId))) {
    const removed = previousBlocked.filter(item => item.coachId === coachId);
    for (const date of new Set(removed.map(item => item.date))) {
      const supply = underlyingAvailabilitySupply(slots, planning, blocked, coachId, date, date);
      for (const range of supply) for (const prior of removed.filter(item => item.date === date)) {
        if (!intersects(range, prior)) continue;
        additions.push(...subtract([clip(range, prior)], [...coverage, ...additions]));
      }
    }
  }
  return additions.length ? { base: [...model.base, ...copy(additions)], overlays: model.overlays } : model;
}
