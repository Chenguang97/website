import { subtractMinuteInterval } from "./intervals.mjs";
import { isActiveBooking, rangesOverlap, slotSort } from "./scheduling.mjs";

import { recordMinuteOf as minuteOf, timeOf } from "./calendar-primitives.mjs";

function subtractOccupancy(slot, occupied) {
  const cuts = occupied.filter(other => slot.coachId === other.coachId && slot.date === other.date)
    .map(other => [minuteOf(other.start), minuteOf(other.end)]);
  const ranges = subtractMinuteInterval(minuteOf(slot.start), minuteOf(slot.end), cuts);
  return ranges.map(([start, end], index) => start === minuteOf(slot.start) && end === minuteOf(slot.end) ? slot : ({
    ...slot, id: index === 0 ? slot.id : `${slot.id}:remainder:${start}`,
    start: timeOf(start), end: timeOf(end),
  }));
}

// Rebase only published booking changes onto an editor's open-time draft.
// Removed/edited supply stays a draft; current booking facts always win.
export function reconcileAvailabilityDraft(draft, previousPublished, nextPublished) {
  const previousOpen = new Map(previousPublished.filter((slot) => !slot.booked).map((slot) => [slot.id, slot]));
  const nextOpen = new Map(nextPublished.filter((slot) => !slot.booked).map((slot) => [slot.id, slot]));
  const bookings = nextPublished.filter((slot) => slot.booked);
  const occupied = bookings.filter(isActiveBooking);
  const open = draft.filter((slot) => !slot.booked).flatMap((slot) => {
    const previous = previousOpen.get(slot.id);
    const next = nextOpen.get(slot.id);
    const unchanged = previous && JSON.stringify(slot) === JSON.stringify(previous);
    if (unchanged && !next) return [];
    const value = unchanged && next ? next : slot;
    return subtractOccupancy(value, occupied);
  });
  for (const [id, slot] of nextOpen) {
    if (previousOpen.has(id)) continue;
    open.push(...subtractOccupancy(slot, [...occupied, ...open]));
  }
  const usedIds = new Set(bookings.map((slot) => slot.id));
  const uniqueOpen = open.map((slot) => {
    let id = slot.id;
    let suffix = 0;
    while (usedIds.has(id)) id = `${slot.id}:draft:${slot.start}:${++suffix}`;
    usedIds.add(id);
    return id === slot.id ? slot : { ...slot, id };
  });
  return [...uniqueOpen, ...bookings].sort(slotSort);
}

function reconcileRecords(draft, previous, next, keyOf) {
  const oldRecords = new Map(previous.map((item) => [keyOf(item), item]));
  const newRecords = new Map(next.map((item) => [keyOf(item), item]));
  const draftKeys = new Set(draft.map(keyOf));
  return [
    ...draft.flatMap((item) => {
      const key = keyOf(item);
      if (!oldRecords.has(key) || JSON.stringify(item) !== JSON.stringify(oldRecords.get(key))) return [item];
      return newRecords.has(key) ? [newRecords.get(key)] : [];
    }),
    ...next.filter((item) => !oldRecords.has(keyOf(item)) && !draftKeys.has(keyOf(item))),
  ];
}

export function reconcileBlockedDraft(draft, previous, next) {
  return reconcileRecords(draft, previous, next, (item) => item.id);
}

export function reconcilePlanningDraft(draft, previous, next) {
  const result = {};
  for (const key of new Set([...Object.keys(draft), ...Object.keys(next)])) {
    const value = JSON.stringify(draft[key]) !== JSON.stringify(previous[key]) ? draft[key] : next[key];
    if (value !== undefined) result[key] = value;
  }
  for (const key of ["configs", "generatedConfigFingerprints", "editingScopes", "weeklyEditingScopes"]) {
    if (["editingScopes", "weeklyEditingScopes"].includes(key) && ![draft, previous, next].some(value => Object.hasOwn(value, key))) continue;
    const keys = new Set([...Object.keys(draft[key] || {}), ...Object.keys(next[key] || {})]);
    result[key] = {};
    for (const id of keys) {
      const edited = JSON.stringify(draft[key]?.[id]) !== JSON.stringify(previous[key]?.[id]);
      const value = edited ? draft[key]?.[id] : next[key]?.[id];
      if (value !== undefined) result[key][id] = value;
    }
  }
  for (const key of ["locks", "blocks", "templates", "dateOverrides", "suggestions"]) {
    result[key] = reconcileRecords(draft[key] || [], previous[key] || [], next[key] || [], (item) => item.id || JSON.stringify(item));
  }
  return result;
}
