import assert from 'node:assert/strict';
import { defaultCancellationLeadMinutes, parseCancellationLeadMinutes, isValidCancellationLeadMinutes, resolveCancellationLeadMinutes, getCancellationEligibility } from '../js/domain/booking-policy.mjs';
import { createZonedWallTime } from '../js/domain/zoned-wall-time.mjs';
import { createOwnerApp } from './fixtures/core-owner-harness.mjs';

const bad = [undefined, null, false, true, '', ' ', '\t\n', [], [0], {}, { minutes: 0 }, -1, '-1', NaN, Infinity, 'NaN', 'Infinity'];
const valid = [[0,0], ['0',0], [' 0 ',0], [120,120], ['120',120], [0.5,0.5], ['0.5',0.5], [120.25,120.25], [10000000.5,10000000.5]];
const booking={id:'b',coachId:'maya',date:'2035-01-08',start:'09:00',end:'09:30',booked:true,status:'Booked',lessonPrice:127,studentUserId:'real',unknown:{keep:[1]}};
const time=createZonedWallTime('America/Phoenix'),start=time.instant(booking.date,booking.start).getTime();
const before=JSON.stringify(booking);
for(const value of bad) {
 assert.equal(parseCancellationLeadMinutes(value),null);
 assert.equal(isValidCancellationLeadMinutes(value),false);
 assert.equal(resolveCancellationLeadMinutes(value),defaultCancellationLeadMinutes);
 for(const [delta,expected]of [[-1,true],[0,true],[1,false]]) {
  const result=getCancellationEligibility(booking,new Date(start-1440*60000+delta),value,time.instant);
  assert.equal(result.allowed,expected);assert.equal(result.leadMinutes,1440);
 }
 assert.equal(getCancellationEligibility(booking,new Date(start-60000),value,time.instant).allowed,false);
}
for(const [value,minutes]of valid) {
 assert.equal(parseCancellationLeadMinutes(value),minutes);assert.equal(isValidCancellationLeadMinutes(value),true);assert.equal(resolveCancellationLeadMinutes(value),minutes);
 for(const [delta,expected]of [[-1,true],[0,true],[1,false]]) {
  const result=getCancellationEligibility(booking,new Date(start-minutes*60000+delta),value,time.instant);
  assert.equal(result.allowed,expected);assert.equal(result.cutoff.getTime(),start-minutes*60000);assert.equal(result.leadMinutes,minutes);
 }
}
assert.equal(JSON.stringify(booking),before);
// The real runtime lead binder reads the saved owner field through the shared
// parser. This fixture is test-only; no new production state/test port is added.
const {api}=createOwnerApp();
for(const value of [...bad.filter(value=>!Number.isNaN(value)&&value!==Infinity),...valid.map(([value])=>value)]) {
 api.fixture.installProfiles({maya:{name:'Actual',rate:60,servedRinks:['A'],lessonOptions:[],...(value===undefined?{}:{cancellationLeadMinutes:value})}});
 assert.equal(api.getBookingCancellationLeadMinutes(booking),resolveCancellationLeadMinutes(value));
}
console.log('Cancellation policy PASS: shared parse/valid/resolve, invalid type fallback, zero/numeric strings/fractional legacy, exact ±1ms zoned cutoff and actual core saved-profile binder.');
