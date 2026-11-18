import assert from 'node:assert/strict';
import { createSchedulingConfig, schedulingConfigFingerprint, normalizeSchedulingConfig, validateSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { analyzeScheduleConnections, summarizeScheduleFailures } from '../js/domain/schedule-connections.mjs';
import { generateDaySchedule } from '../js/domain/automatic-scheduling.mjs';
import { reviewDaySchedule, connectionIssues, inspectScheduleDay, validatePreviewDay } from '../js/domain/schedule-review.mjs';
import { checkScheduledBooking } from '../js/domain/booking-feasibility.mjs';
import { minuteOf } from '../js/domain/calendar-primitives.mjs';
const days = [0,1,2,3,4,5,6], date = '2036-04-15', coachId = 'coach';
const booking = (id, start, end, location, extra = {}) => ({ id, coachId, date, start, end, location, booked: true, status: 'Booked', lessonPrice: 123, student: { name: 'Preserved' }, unknown: { keep: [1] }, ...extra });
function configuration(gap = 0, prep = 0, route = 30) {
  const config = createSchedulingConfig(['Alpha', 'Beta']);
  config.enabled = true;
  config.workDays = days.map(() => ({ enabled: true, start: '08:00', end: '18:00' }));
  config.locations.forEach(place => place.windows = [{ days, start: '08:00', end: '18:00' }]);
  config.sameRinkGap = gap; config.onlinePreparationMinutes = prep;
  config.travelRules = route === null ? [] : [{ from: 'Alpha', to: 'Beta', days, start: '00:00', end: '24:00', minutes: route }];
  return config;
}
function compare(bookings, config, expected, locks = [], estimates = []) {
  const input = { date, coachId, config, bookings, locks, estimates, durations: [30] };
  const before = JSON.stringify(input);
  const analysis = analyzeScheduleConnections({ date, lessons: bookings, config, rests: locks, estimates });
  const reviewed = reviewDaySchedule(input);
  assert.equal(analysis.issues[0]?.code || null, expected);
  assert.equal(reviewed.feasible === false, Boolean(expected), JSON.stringify(reviewed));
  if (expected) {
    assert(reviewed.issues.some(issue => issue.code === expected));
    assert.equal(reviewed.alternatives.length, 0);
  } else {
    const generated = generateDaySchedule(input);
    assert.notEqual(generated.feasible, false);
    assert(generated.blocks.filter(block => block.kind === 'commute').every(block => ![block.from, block.to].includes('Zoom')));
    assert(generated.blocks.filter(block => block.kind === 'commute').every(block => !bookings.some(item => minuteOf(item.start) < minuteOf(block.end) && minuteOf(item.end) > minuteOf(block.start))));
    for (const candidate of bookings) {
      const result = checkScheduledBooking({ candidate: { ...candidate, replacesBookingId: candidate.id }, bookings, config, locks, estimates });
      assert(result.allowed, JSON.stringify(result));
    }
    assert.deepEqual(validatePreviewDay({ ...generated, coachId }, input), [], 'Generated preview validates against the same kernel');
  }
  assert.equal(JSON.stringify(input), before);
  return reviewed;
}
for (const [gap, prep] of [[0,0],[15,5],[5,15],[15,15]]) {
  const start = gap > 0 || prep > 0 ? '10:15' : '10:00';
  compare([booking('one','09:30','10:00','Zoom'), booking('two',start,'11:00','Zoom')], configuration(gap, prep, null), null);
}
for (const order of [['Alpha','Zoom'],['Zoom','Alpha']]) compare([booking('one','09:00','09:30',order[0]),booking('two','14:30','15:00',order[1])],configuration(0,0,null),null);
const at = (zStart, zEnd, bStart) => [booking('a','09:00','09:30','Alpha'),booking('z',zStart,zEnd,'Zoom'),booking('b',bStart,'12:00','Beta')];
compare(at('10:00','10:30','10:40'),configuration(),null); // full trip before online lesson
compare(at('09:40','10:00','10:30'),configuration(),null); // full trip after online lesson
compare(at('09:45','10:00','10:20'),configuration(), 'route-insufficient'); // sum=35 but neither gap can hold 30
compare(at('09:40','10:00','10:30'),configuration(0,0,null),'route-missing');
compare(at('09:40','10:00','10:20'),configuration(),'route-insufficient');
compare(at('10:00','10:30','10:40'),configuration(0,10),'route-insufficient'); // prep cannot replace last ten travel minutes
compare(at('10:10','10:30','10:40'),configuration(0,10),null);
compare([booking('a','09:00','10:00','Alpha'),booking('z','10:09','11:00','Zoom')],configuration(0,10),'online-preparation');
compare([booking('a','09:00','10:00','Zoom'),booking('z','10:09','11:00','Zoom')],configuration(10,0),'class-gap');
const rest = { id: 'pause', coachId, date, kind: 'rest', source: 'manual', start: '09:40', end: '09:50', locked: true };
compare(at('10:10','10:30','10:40'),configuration(), 'route-insufficient', [rest]);
const timeWindow = configuration(); timeWindow.travelRules[0].start = '10:00';
compare(at('10:10','10:30','11:00'),timeWindow,null);
const flexible = configuration(0,10);
flexible.lunch = { mode: 'flexible', start: '09:30', end: '10:00', duration: 30 };
compare(at('10:15','10:45','11:30'), flexible, null);
const lockZoom = { id: 'locked-online', coachId, date, start: '10:15', end: '10:45', kind: 'open', location: 'Zoom', locked: true };
compare([booking('a','09:00','09:30','Alpha')], configuration(0,10,null), null, [lockZoom]);
const boundary = configuration(0,0,null); boundary.workDays.forEach(day => day.end = "24:00");
compare([booking('z','23:07','24:00','Zoom')], boundary, null);
const prepRest = { id: 'must-rest', coachId, date, start: '09:50', end: '10:00', kind: 'rest', source: 'manual', locked: true };
compare([booking('z','10:00','11:00','Zoom')],configuration(0,10,null),'online-preparation',[prepRest]);
const gapLunch = configuration(20,5,null);
gapLunch.lunch = { mode: 'fixed', start: '09:30', end: '09:50', duration: 20 };
compare([booking('a','09:00','09:30','Alpha'),booking('z','10:00','11:00','Zoom')],gapLunch,null);
const flexibleGapLunch = { ...gapLunch, lunch: { mode: 'flexible', start: '09:30', end: '09:50', duration: 20 } };
compare([booking('a','09:00','09:30','Alpha'),booking('z','10:00','11:00','Zoom')], flexibleGapLunch, null);
const estimated = configuration(0,10,null);
compare(at('10:10','10:30','10:40'), estimated, null, [], [{ from: 'Alpha', to: 'Beta', days, start: '00:00', end: '24:00', drivingMinutes: 20 }]);
const emptyPlanning = { locks: [], blocks: [], templates: [], dateOverrides: [] };
assert(!inspectScheduleDay({ date, coachId, bookings: [booking('a','09:00','09:30','Alpha'),booking('z','14:30','15:00','Zoom')], config: configuration(0,0,null), planning: emptyPlanning }).some(issue => /通勤/.test(issue.message)));
const prepDay = compare([booking('z','10:00','11:00','Zoom')],configuration(0,10),null);
const edited = structuredClone(prepDay); edited.blocks.find(block => block.source === 'online-preparation').end = '09:59';
assert(validatePreviewDay(edited, { date, coachId, bookings: [booking('z','10:00','11:00','Zoom')], config: configuration(0,10), locks: [] }).some(message => message.includes('线上课前准备时间不足')));
const legacy = configuration(); delete legacy.onlinePreparationMinutes;
assert.equal(schedulingConfigFingerprint(legacy), schedulingConfigFingerprint({ ...legacy, onlinePreparationMinutes: 0 }));
assert.notEqual(schedulingConfigFingerprint(legacy), schedulingConfigFingerprint({ ...legacy, onlinePreparationMinutes: 1 }));
assert.equal(normalizeSchedulingConfig(legacy,['Alpha','Beta']).onlinePreparationMinutes,0);
for (const value of [-1, 0.5, 'bad', '', null, false]) assert(validateSchedulingConfig({ ...legacy, onlinePreparationMinutes: value }).some(message => message.includes('线上课前准备')));
const summary = summarizeScheduleFailures([{ feasible: false, issues: [{ code: 'route-missing' }] }, { feasible: false, issues: [{ code: 'online-preparation' }] }, { feasible: false, issues: [{ code: 'lunch' }] }]);
assert(summary.includes('通勤路线缺失 1 天') && summary.includes('线上课前准备时间不足 1 天') && summary.includes('午休冲突 1 天'));
console.log('Zoom connections PASS: physical context, contiguous trips before/after, overlap/preparation/class-gap, route windows/rests, generated/manual/booking agreement, missing=zero fingerprint, input immutability and mixed summary.');
