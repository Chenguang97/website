import assert from 'node:assert/strict';
import { calendarContours, calendarChangedRegions } from '../js/ui/calendar-contours.mjs';
const rect = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
const area = (loops) => loops.reduce((sum, points) => sum + points.reduce((value, point, index) => {
  const next = points[(index + 1) % points.length]; return value + point[0] * next[1] - point[1] * next[0];
}, 0) / 2, 0);
const segments = (loops) => loops.flatMap((points) => points.map((point, index) => [point, points[(index + 1) % points.length]]));
const adjacent = [rect(0, 540, 1, 570), rect(0, 570, 1, 600), rect(1, 540, 2, 600)];
const snapshot = JSON.stringify(adjacent), merged = calendarContours(adjacent);
assert.equal(merged.length, 1, 'Adjacent times and dates form one component regardless of venue.');
assert.equal(merged[0].length, 1); assert.equal(merged[0][0].length, 4, 'No internal grid edges remain.'); assert.equal(area(merged[0]), 120);
assert.equal(JSON.stringify(adjacent), snapshot, 'Geometry must not mutate availability or clipboard inputs.');
const l = calendarContours([rect(0, 0, 1, 60), rect(1, 30, 2, 60)]);
assert.equal(l.length, 1); assert.equal(l[0][0].length, 6); assert.equal(area(l[0]), 90, 'An L-shaped outline must not enclose its missing corner.');
assert(segments(l[0]).some(([a, b]) => a[1] === 30 && b[1] === 30), 'The real notch boundary remains visible.');
assert.equal(calendarContours([rect(0, 0, 1, 30), rect(1, 30, 2, 60)]).length, 2, 'Corner-only contacts remain separate.');
assert.equal(calendarContours([rect(0, 0, 1, 30), rect(0, 60, 1, 90)]).length, 2, 'Unselected gaps do not acquire an enclosing rectangle.');
const hole = calendarContours([rect(0, 0, 3, 30), rect(0, 60, 3, 90), rect(0, 30, 1, 60), rect(2, 30, 3, 60)]);
assert.equal(hole.length, 1); assert.equal(hole[0].length, 2); assert.equal(area(hole[0]), 240, 'An unselected interior hole remains excluded.');
const exact = calendarContours([rect(0, 587, 1, 615), rect(0, 615, 1, 672), rect(0, 600, 1, 650)]);
assert.equal(area(exact[0]), 85, 'Overlapping pieces merge without rounding minute endpoints.');
assert.equal(Math.min(...exact[0][0].map((point) => point[1])), 587);
assert.deepEqual(calendarContours([]), []);
console.log('Calendar contours passed (shared edges, dates, notches, gaps, holes, minute precision, immutable inputs).');

const before = [{ date: '2026-11-16', start: '09:47', end: '11:12', location: 'A' }];
const after = [{ ...before[0], end: '10:00' }, { ...before[0], start: '10:00', end: '10:30', location: 'B' }, { ...before[0], start: '10:30' }];
assert.deepEqual(calendarChangedRegions(before, after), [{ date: before[0].date, start: '10:00', end: '10:30' }], 'Changing a middle segment must not outline unchanged fragments from split records.');
assert.deepEqual(calendarChangedRegions(before, [after[0], after[2]]), [{ date: before[0].date, start: '10:00', end: '10:30' }], 'Closing under a reference card must outline only the actual removed portion.');
assert.deepEqual(calendarChangedRegions(before, [{ ...before[0], end: '10:00' }, { ...before[0], start: '10:00' }]), [], 'Record boundaries alone must not change the visual outline.');

const trimmed = calendarContours([rect(0, 0, 1, 90)], [rect(0, 30, 1, 60)]);
assert.equal(trimmed.length, 2); assert.equal(trimmed.reduce((sum, loops) => sum + area(loops), 0), 60, 'An active selection suppresses draft outlines inside its exact area.');
