import assert from "node:assert/strict";
import { reconcileAvailabilityDraft, reconcileBlockedDraft, reconcilePlanningDraft } from "../js/domain/schedule-draft.mjs";

const slot = (id, start, end, extra = {}) => ({ id, coachId: "maya", date: "2027-01-04", start, end, location: "Polar Ice Rink", booked: false, ...extra });
const before = [slot("bookable", "08:00", "08:30"), slot("edited", "10:00", "10:30"), slot("removed", "11:00", "11:30")];
const draft = [before[0], { ...before[1], location: "Arcadia Ice Arena" }, slot("draft-only", "12:00", "12:30")];
const booked = { ...before[0], booked: true, status: "Booked", student: { name: "Ada" } };
const after = [booked, before[1], before[2]];
const untouched = JSON.stringify({ before, draft, after });
const merged = reconcileAvailabilityDraft(draft, before, after);
assert.equal(merged.find((item) => item.id === "bookable").booked, true);
assert.equal(merged.find((item) => item.id === "edited").location, "Arcadia Ice Arena", "A booking must not publish or discard an unrelated rink edit.");
assert(merged.some((item) => item.id === "draft-only"), "New unpublished supply must survive.");
assert(!merged.some((item) => item.id === "removed"), "Deleted draft supply must not return.");
assert.equal(JSON.stringify({ before, draft, after }), untouched, "Rebasing must be pure.");

const cancelled = { ...booked, status: "Cancelled" };
const restored = slot("reopened", "08:00", "08:30");
const cancelledDraft = reconcileAvailabilityDraft(merged, after, [cancelled, restored, ...before.slice(1)]);
assert(cancelledDraft.some((item) => item.id === "reopened" && !item.booked));
assert.equal(cancelledDraft.find((item) => item.id === "bookable").status, "Cancelled");
assert.equal(cancelledDraft.find((item) => item.id === "edited").location, "Arcadia Ice Arena");

const broadDraft = [slot("broad", "07:30", "09:00")];
const clipped = reconcileAvailabilityDraft(broadDraft, [], [booked]);
assert.deepEqual(clipped.filter((item) => !item.booked).map((item) => [item.start, item.end]), [["07:30", "08:00"], ["08:30", "09:00"]], "Even a manually edited draft cannot overlap a new booking.");
const noDuplicates = reconcileAvailabilityDraft([restored], [booked], [cancelled, { ...restored, id: "new-release" }]);
assert.equal(noDuplicates.filter((item) => !item.booked).length, 1, "Released time must not duplicate existing draft supply.");

const originalWindow = slot("window", "08:00", "09:00");
const editedWindow = { ...originalWindow, location: "Arcadia Ice Arena" };
const partialBooking = { ...booked, id: "window" };
const remainingWindow = slot("window:after:08:30", "08:30", "09:00");
const partialRebase = reconcileAvailabilityDraft([editedWindow], [originalWindow], [partialBooking, remainingWindow]);
assert.deepEqual(partialRebase.filter((item) => !item.booked).map((item) => [item.start, item.end, item.location]), [["08:30", "09:00", "Arcadia Ice Arena"]], "Partially consuming published supply must preserve an unpublished location edit on its remainder.");
assert.equal(new Set(partialRebase.map((item) => item.id)).size, partialRebase.length, "A clipped draft remainder must not reuse its new booking's ID.");

// An availability undo may contain an older booking snapshot. Rebasing restores
// the open-time edit while preserving a later booking or cancellation.
const undone = reconcileAvailabilityDraft(before, before, after);
assert.equal(undone.find((item) => item.id === "bookable").booked, true);

const previousPlanning = { configs: { maya: { gap: 0 }, alex: { gap: 0 } }, locks: [{ id: "old-lock", start: "08:00" }] };
const localPlanning = { configs: { maya: { gap: 5 }, alex: { gap: 0 } }, locks: [{ id: "private-lock", start: "10:00" }] };
const remotePlanning = { configs: { maya: { gap: 2 }, alex: { gap: 3 } }, locks: [{ id: "old-lock", start: "08:00" }, { id: "remote-lock", start: "11:00" }] };
const planning = reconcilePlanningDraft(localPlanning, previousPlanning, remotePlanning);
assert.equal(planning.configs.maya.gap, 5, "A local rule edit survives incoming published facts.");
assert.equal(planning.configs.alex.gap, 3, "Untouched rules adopt the newly published version.");
assert.deepEqual(planning.locks.map((item) => item.id), ["private-lock", "remote-lock"], "Merge must preserve local deletions and additions, while receiving new remote locks.");
assert.deepEqual(reconcileBlockedDraft([{ id: "private" }], [], [{ id: "private" }]), [{ id: "private" }], "Receiving an existing record must not duplicate it.");
console.log("Schedule draft tests passed (unpublished edits, cancellation, occupancy, undo rebasing).");

// Compatibility regression: rebasing booking facts must retain unknown fields.
const extendedPrevious = { ...previousPlanning, custom: { keep: true }, removed: 1 };
const extendedDraft = { ...localPlanning, custom: { keep: 'local' } };
const extendedRemote = { ...remotePlanning, custom: { keep: 'remote' }, removed: 1, incoming: { next: true } };
const extendedBefore = JSON.stringify([extendedDraft, extendedPrevious, extendedRemote]);
const extended = reconcilePlanningDraft(extendedDraft, extendedPrevious, extendedRemote);
assert.deepEqual(extended.custom, { keep: 'local' });
assert(!Object.hasOwn(extended, 'removed'), 'An explicit local deletion survives rebasing.');
assert.deepEqual(extended.incoming, { next: true });
assert.equal(JSON.stringify([extendedDraft, extendedPrevious, extendedRemote]), extendedBefore);
assert.deepEqual(reconcilePlanningDraft(extendedPrevious, extendedPrevious, extendedRemote).custom, { keep: 'remote' });
console.log('Unknown planning fields, remote additions and local deletions survive rebase.');
