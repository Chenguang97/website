import assert from 'node:assert/strict';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { generateDaySchedule } from '../js/domain/automatic-scheduling.mjs';
import { reviewDaySchedule, validatePreviewDay } from '../js/domain/schedule-review.mjs';
import { checkScheduledBooking } from '../js/domain/booking-feasibility.mjs';
import { minuteOf } from '../js/domain/calendar-primitives.mjs';
const date = '2035-01-08', coachId = 'maya';
const booking = (id, start, end, location = 'Zoom') => ({ id, coachId, date, start, end, location, booked: true, status: 'Booked', lessonPrice: 123, unknown: { keep: [1] } });
function config(prep) {
  const value = createSchedulingConfig(['A']); value.enabled = true;
  value.workDays = Array.from({ length: 7 }, () => ({ enabled: true, start: '08:00', end: '18:00' }));
  value.locations[0].windows = [{ days: [0,1,2,3,4,5,6], start: '08:00', end: '18:00' }];
  value.onlinePreparationMinutes = prep;
  return value;
}
const results = [];
for (const [start, prep, notBefore, insufficient] of [
  ['08:05',0,0,false], ['08:05',0,480,false], ['08:05',10,0,true], ['08:05',10,480,true],
  ['08:10',10,0,false], ['08:10',10,480,false], ['08:15',10,486,true], ['08:15',10,485,false],
  ['08:05',10,485,false], ['08:05',10,500,false], ['08:05',10,550,false],
]) {
  const input = { date, coachId, config: config(prep), notBefore, bookings: [booking('online', start, '09:00')], locks: [] };
  const original = JSON.stringify(input);
  const generated = generateDaySchedule(input), day = reviewDaySchedule(input);
  assert.equal(generated.feasible === false, insufficient, JSON.stringify({start,prep,notBefore,generated}));
  assert.equal(day.feasible === false, insufficient);
  if (insufficient) {
    assert(day.issues.some(issue => issue.code === 'online-preparation' && issue.message.includes('线上课前准备时间不足')));
    assert.equal(day.alternatives.length,0);
    assert(!day.blocks.some(block => block.source === 'online-preparation'));
    assert(validatePreviewDay({ ...day, coachId }, input).some(message => message.includes('线上课前准备时间不足')));
  } else {
    assert.deepEqual(validatePreviewDay({ ...day, coachId }, input),[]);
    assert(day.blocks.every(block => minuteOf(block.start) >= Math.max(480,notBefore)));
    assert(day.open.some(range => minuteOf(range.start) >= Math.max(540,notBefore)), 'A past/started Zoom does not disable remaining future optimization');
    if (minuteOf(start) <= notBefore || prep === 0) assert(!day.blocks.some(block => block.source === 'online-preparation'));
  }
  assert.equal(JSON.stringify(input),original);
  results.push({start,prep,notBefore,failed:day.feasible===false,issues:day.issues.map(issue=>issue.code)});
}
// Insufficient historic preparation is not a new future constraint.
const historical = { date, coachId, config: config(10), notBefore: 500,
  bookings: [booking('prior','07:30','08:00','A'),booking('started','08:05','09:00')], locks: [] };
const historyDay = reviewDaySchedule(historical);
assert.notEqual(historyDay.feasible,false);
assert(!historyDay.blocks.some(block => block.source === 'online-preparation'));
assert.deepEqual(validatePreviewDay({ ...historyDay,coachId },historical),[]);
console.log('Zoom boundary PASS:',JSON.stringify(results));

// A started availability range can push notBefore into the future. That cutoff
// must not relabel a still-future Zoom as an already-started lesson.
const clipped = { date, coachId, config: config(10), notBefore: 495, currentMinute: 486,
  bookings: [booking('future-at-cutoff','08:15','09:00')], locks: [] };
assert(reviewDaySchedule(clipped).issues.some(issue=>issue.code==='online-preparation'));
const actuallyStarted = { ...clipped, bookings: [booking('already-started','08:05','09:00')] };
assert.notEqual(reviewDaySchedule(actuallyStarted).feasible,false);
assert(!reviewDaySchedule(actuallyStarted).blocks.some(block=>block.source==='online-preparation'));
console.log('Zoom clock separation PASS: started-range optimization cutoff never turns a future lesson into history.');

for (const [start, prep, clock, insufficient] of [['08:05',10,480,true],['08:05',0,480,false],['08:10',10,480,false],['08:15',10,486,true]]) {
 const candidate = booking('new-candidate', start, '09:00');
 const result = checkScheduledBooking({ candidate, bookings: [], config: config(prep), currentMinute: clock });
 assert.equal(result.allowed,!insufficient);
 if (insufficient) assert.equal(result.reason,'online-preparation');
}
console.log('Zoom new-booking boundary PASS: work/current-clock preparation agrees with generated and manually validated plans.');

const idlessHistory = { ...historical, bookings: historical.bookings.map(({ id, ...item }) => item) };
assert.notEqual(reviewDaySchedule(idlessHistory).feasible,false);
assert(!reviewDaySchedule(idlessHistory).blocks.some(block=>block.source==='online-preparation'));

const nextMinute = { date, coachId, config: config(10), notBefore: 485, currentMinute: 484,
  bookings: [booking('not-started-next-minute','08:05','09:00')], locks: [] };
assert(reviewDaySchedule(nextMinute).issues.some(issue=>issue.code==='online-preparation'));

const existingPreparation = { id:'original-historical-buffer', coachId, date, kind:'rest', source:'online-preparation', locked:true, start:'07:55', end:'08:05', unknown:{keep:[1]} };
const suppliedHistory = { ...historical, bookings:[booking('started','08:05','09:00')], locks:[existingPreparation] };
const suppliedDay=reviewDaySchedule(suppliedHistory);
assert.notEqual(suppliedDay.feasible,false);
assert.deepEqual(validatePreviewDay({...suppliedDay,coachId},suppliedHistory),[]);
assert.deepEqual(suppliedDay.blocks.find(block=>block.id===existingPreparation.id),existingPreparation);
assert.equal(suppliedDay.blocks.filter(block=>block.source==='online-preparation').length,1,'Only the already supplied original block is present');
console.log('Zoom historical buffer PASS: supplied immutable occupancy retains identity/unknown fields and is never re-labelled a new retrospective reservation.');
