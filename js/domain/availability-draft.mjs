import { subtractAvailability, availabilityRangesOverlap } from "./availability-ranges.mjs";

const copy = (value) => JSON.parse(JSON.stringify(value));
const owns = (a, b) => a.coachId === b.coachId;
const subtract = (ranges, cuts) => ranges.flatMap((range) => subtractAvailability(range, cuts.filter((cut) => owns(range, cut))));

/** Editing supply, independent of undo retention and persisted booking facts.
 * base: immutable supply captured on edit entry (including recovered consumed supply).
 * overlays, in application order: { id, cuts, ranges, provenance }.
 * cuts identify the original removal; ranges cover lower layers at the current
 * destination. Replacing an overlay keeps its original cuts, so moving it again
 * reveals exactly the covered base/lower overlay, including notes/unknown fields.
 * The runtime owner adopts/finalizes these values; this is not a storage schema.
 */
export function createAvailabilityDraft(base) {
  return { base: base.filter((range) => !range.booked), overlays: [] };
}

export function setAvailabilityOverlay(model, { id, cuts = [], ranges = [], provenance }) {
  if (!id || !provenance) throw new TypeError("Overlay requires an ID and explicit provenance");
  if ([...cuts, ...ranges].some((range) => range.booked)) throw new TypeError("Booking facts cannot be edited as supply");
  const index = model.overlays.findIndex((overlay) => overlay.id === id);
  const previous = model.overlays[index];
  const overlay = copy({ id, cuts: previous ? previous.cuts : cuts, ranges, provenance });
  const overlays = model.overlays.slice();
  if (previous) overlays[index] = overlay;
  else overlays.push(overlay);
  return { base: model.base, overlays };
}

export function removeAvailabilityOverlay(model, id) {
  return { base: model.base, overlays: model.overlays.filter((overlay) => overlay.id !== id) };
}

// Provenance travels alongside supply, never overwrites persisted range fields.
export function projectAvailabilityDraft(model) {
  let entries = model.base.map((range) => ({ range, provenance: { kind: "base", sourceId: range.id } }));
  for (const overlay of model.overlays) {
    entries = entries.flatMap((entry) => subtract([entry.range], [...overlay.cuts, ...overlay.ranges]).map((range) => ({ range, provenance: entry.provenance })));
    entries.push(...overlay.ranges.map((range) => ({ range, provenance: { ...copy(overlay.provenance), overlayId: overlay.id } })));
  }
  return entries;
}

// Input to planOpenAvailabilityChange({ underlying }): reveal only the vacated
// destination, not the original source removed by the edit. Keep lower overlays.
export function revealAvailabilityUnderOverlay(model, id, removals) {
  const overlay = model.overlays.find((item) => item.id === id);
  if (!overlay) return [];
  const index = model.overlays.indexOf(overlay);
  const lower = { base: model.base, overlays: [...model.overlays.slice(0, index), { ...overlay, ranges: [] }] };
  const higherCuts = model.overlays.slice(index + 1).flatMap((item) => [...item.cuts, ...item.ranges]);
  const visibleLower = subtract(projectAvailabilityDraft(lower).map(({ range }) => range), higherCuts);
  return visibleLower.flatMap((range) => removals.flatMap((source) => {
    if (!owns(range, source) || range.location === source.location || !availabilityRangesOverlap(range, source)) return [];
    return [{ ...range, start: range.start < source.start ? source.start : range.start, end: range.end > source.end ? source.end : range.end }];
  }));
}
