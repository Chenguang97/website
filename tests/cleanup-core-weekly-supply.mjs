import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveWeeklySupply } from '../js/domain/weekly-supply.mjs';
const row = (id, extra = {}) => ({ id, coachId: 'owner', date: '2040-01-02', start: '09:07', end: '12:13', location: 'Zoom', booked: false, ...extra });
const template = { id: 'weekly', coachId: 'owner', effectiveFrom: '2039-12-01', effectiveUntil: null,
  workWeek: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '09:07', end: '12:13', location: 'Zoom' })) };
const outputs = [];
for (let seed = 0; seed < 48; seed++) {
  const date = `2040-01-${String(2 + seed % 5).padStart(2, '0')}`;
  const slots = [row('legacy', { date, unknown: { preserve: seed }, ...(seed % 2 ? { weeklyTemplateId: 'old' } : {}) }),
    row('foreign', { coachId: 'other', date }), row('booked', { date, booked: true, status: seed % 3 ? 'Booked' : 'Cancelled', start: '10:00', end: '10:30' })];
  const planning = { templates: seed % 7 ? [template, ...(seed % 11 ? [] : [{ ...template, id: 'tie' }])] : [], dateOverrides: [
    ...(seed % 2 ? [{ id: 'manual', coachId: 'owner', date, kind: 'open', source: 'manual', start: '11:07', end: '12:13', location: 'Zoom', note: 'exact' }] : []),
    ...(seed % 5 ? [] : [{ id: 'closure', coachId: 'owner', date, kind: 'availability-closure', recurrence: 'once', start: '09:17', end: '09:37' }]),
    ...(seed % 4 ? [] : [{ id: 'basis', coachId: 'owner', date, kind: 'optimization-basis', ranges: [] }]),
  ] };
  const blocked = seed % 3 ? [] : [row('block', { date, start: '11:13', end: '11:27' })];
  const before = JSON.stringify([slots, planning, blocked]);
  const result = resolveWeeklySupply(slots, planning, blocked, 'owner', '2040-01-01', '2040-01-07');
  assert.equal(JSON.stringify([slots, planning, blocked]), before);
  assert.strictEqual(result.find(row => row.id === 'foreign'), slots[1]);
  assert.strictEqual(result.find(row => row.id === 'booked'), slots[2]);
  outputs.push(result);
}
assert.equal(createHash('sha256').update(JSON.stringify(outputs)).digest('hex'), 'e3edac7513490c6b7790369ae64553fb19535945155f77830b932357ac8c5364');
let reads = 0;
const slots = Array.from({ length: 1200 }, (_, index) => {
  const value = row(`other-${index}`);
  Object.defineProperty(value, 'coachId', { enumerable: true, get() { reads++; return 'other'; } });
  return value;
});
const result = resolveWeeklySupply(slots, { templates: [template], dateOverrides: [] }, [], 'owner', '2040-01-01', '2040-01-31');
assert.equal(result.length, slots.length + 31);
console.log(JSON.stringify({ records: slots.length, requestedDays: 31, coachReads: reads }));
assert(reads < slots.length * 10, 'Bounded weekly resolution must not rescan foreign-coach records for each requested day');
const empty = [];
assert.strictEqual(resolveWeeklySupply(empty, { templates: [] }, [], 'owner', '2040-01-01', '2040-01-31'), empty);
console.log('Cleanup weekly supply PASS: 48 baseline cases, stable order/IDs/ties/closures/overrides/bookings/unknowns, unchanged fact identity and bounded candidate indexing.');
