import assert from 'node:assert/strict';
import { createAvailabilityDraft, setAvailabilityOverlay, removeAvailabilityOverlay, projectAvailabilityDraft, revealAvailabilityUnderOverlay } from '../js/domain/availability-draft.mjs';
import { planContextOpenAvailabilityChange } from '../js/domain/scheduling-context.mjs';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { reserveBooking, cancelBookingInSchedule } from '../js/domain/bookings.mjs';

const date = '2027-01-04', coachId = 'maya';
const range = (id, start, end, location, extra = {}) => ({ id, coachId, date, start, end, location, booked: false, ...extra });
const a = range('a', '09:07', '10:08', 'A', { note: 'original', unknown: { retained: true } });
const b = range('b', '10:08', '11:09', 'B');
const c = range('c', '11:09', '12:10', 'C');
const booking = range('booked', '14:00', '14:30', 'A', { booked: true, status: 'Booked', lessonPrice: 80 });
const initial = [a, b, c, booking];
const before = structuredClone(initial);
const freeze = (value) => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
freeze(initial);
let model = createAvailabilityDraft(initial);
assert.equal(model.base.length, 3, 'Bookings are separate facts, not editing supply');
const provenance = { kind: 'calendar-move', sourceIds: ['a'], scope: 'dates' };
model = setAvailabilityOverlay(model, { id: 'move-a', cuts: [a], ranges: [{ ...b, id: 'moved-a', location: 'A' }], provenance });
assert.deepEqual(projectAvailabilityDraft(model).map(({ range }) => range.location), ['C', 'A']);
assert.deepEqual(revealAvailabilityUnderOverlay(model, 'move-a', [{ ...b, location: 'A' }]), [b]);
const afterFirst = structuredClone(model);
freeze(model);
model = setAvailabilityOverlay(model, { id: 'move-a', cuts: [b], ranges: [{ ...c, location: 'A' }], provenance });
const projected = projectAvailabilityDraft(model);
assert(projected.some(({ range }) => range.id === 'b' && range.location === 'B'), 'Moving again restores destination B without an undo stack');
assert(!projected.some(({ range }) => range.id === 'a'), 'Original source stays removed throughout the same edit');
assert.deepEqual(model.overlays[0].cuts, [a], 'Original removals do not drift with each move');
assert.deepEqual(afterFirst.overlays[0].ranges[0].location, 'A');
assert.deepEqual(projectAvailabilityDraft(removeAvailabilityOverlay(model, 'move-a')).map(({ range }) => range), [a, b, c], 'Cancelling the edit restores its original base including unknown fields');
assert.deepEqual(initial, before);

// Lower overlays remain sources in their own right, not merely a published base.
let layered = setAvailabilityOverlay(createAvailabilityDraft([a, b, c]), { id: 'lower', cuts: [], ranges: [{ ...b, location: 'Zoom' }], provenance: { kind: 'manual-date', sourceIds: ['b'] } });
layered = setAvailabilityOverlay(layered, { id: 'upper', cuts: [a], ranges: [{ ...b, location: 'A' }], provenance });
const lower = revealAvailabilityUnderOverlay(layered, 'upper', [{ ...b, location: 'A' }]);
assert.equal(lower[0].location, 'Zoom');
assert.equal(projectAvailabilityDraft(removeAvailabilityOverlay(layered, 'upper')).find(({ range }) => range.location === 'Zoom').provenance.overlayId, 'lower');
const hiddenByLater = setAvailabilityOverlay(layered, { id: 'later', cuts: [], ranges: [{ ...b, location: 'C' }], provenance: { kind: 'manual-date' } });
assert.deepEqual(revealAvailabilityUnderOverlay(hiddenByLater, 'upper', [{ ...b, location: 'A' }]), [], 'A later cover must neither be revealed nor overwritten as underlying supply');
// Partial coverage splits a base record without losing arbitrary fields.
const partial = setAvailabilityOverlay(createAvailabilityDraft([a]), { id: 'partial', ranges: [range('overlay', '09:30', '09:45', 'Zoom')], provenance });
assert.deepEqual(projectAvailabilityDraft(partial).map(({ range }) => [range.start, range.end, range.location]), [['09:07', '09:30', 'A'], ['09:45', '10:08', 'A'], ['09:30', '09:45', 'Zoom']]);
assert.deepEqual(projectAvailabilityDraft(partial)[0].range.unknown, a.unknown);
const foreign = { ...a, coachId: 'other' };
assert.equal(projectAvailabilityDraft(setAvailabilityOverlay(createAvailabilityDraft([foreign]), { id: 'owned', cuts: [a], ranges: [], provenance })).length, 1);
assert.throws(() => setAvailabilityOverlay(model, { id: 'bad', ranges: [booking], provenance }), /Booking facts/);

const planning = { locks: [], blocks: [], dateOverrides: [], templates: [] };
const current = [c, { ...b, id: 'moved-a', location: 'A' }, booking];
const context = { slots: current, planning, blocked: [], config: createSchedulingConfig(['A', 'B', 'C']), profile: { servedRinks: ['A', 'B', 'C'] }, today: date };
const scope = { mode: 'dates', start: date, end: date };
const plan = planContextOpenAvailabilityChange(context, coachId, [{ ...b, location: 'A' }], [range('next', '16:01', '17:02', 'A')], scope, { restoreUnderlying: true, draftModel: afterFirst, overlayId: 'move-a' });
assert(!plan.error);
assert(plan.added.some((range) => range.start === b.start && range.end === b.end && range.location === 'B'), 'Pure planner receives the exact covered destination from provenance model');
assert.deepEqual(current.at(-1), booking);
// Existing planner validates removals against blocked supply before clipping.
// Preserve this rejection in stage 1 (see evidence CORRECTNESS.md).
const protectedPlan = planContextOpenAvailabilityChange({ ...context, blocked: [range('blocked', '10:30', '10:45', 'B')] }, coachId, [{ ...b, location: 'A' }], [], scope, { preserveProtected: true, restoreUnderlying: true, draftModel: afterFirst, overlayId: 'move-a' });
assert.equal(protectedPlan.error, '开放安排已变化，请重新选中时段。');
// Existing booking consumption/cancellation remains owned by booking rules.
const reserved = reserveBooking([a], { ...booking, start: '09:15', end: '09:45' });
let id = 0;
const released = cancelBookingInSchedule(reserved.slots, booking.id, { role: 'coach', name: 'Maya' }, { now: new Date('2027-01-01T00:00:00Z'), createId: () => `release-${++id}`, calendarStep: 15 });
assert(released.slots.some((range) => !range.booked && range.start === '09:15' && range.end === '09:45' && range.location === 'A'));
assert.equal(released.booking.lessonPrice, 80);
console.log('Availability draft model passed (base/overlay provenance, repeated moves, nested/partial cover, cancel, planner contract, booking release; no undo state).');
