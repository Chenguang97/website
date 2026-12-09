import assert from 'node:assert/strict';
import { copyAvailabilitySelection, buildCalendarAvailabilityEdit } from '../js/domain/calendar-availability-edit.mjs';
import { captureAvailabilityModel } from '../js/domain/availability-provenance.mjs';
import { underlyingAvailabilityTimetable, weeklyAvailabilityTimetable } from '../js/domain/availability-timetable.mjs';
import { applyAvailabilityClosures } from '../js/domain/availability-closures.mjs';
import { decodeSchedule, serializeSlots } from '../js/domain/schedule-codec.mjs';
import { reserveBooking, cancelBookingInSchedule } from '../js/domain/bookings.mjs';
const day='2035-01-08', next='2035-01-15'; let serial=0;
const planning={configs:{},templates:[],dateOverrides:[],locks:[],blocks:[],suggestions:[],generatedConfigFingerprints:{}};
const row=(id,date,start,end,location='A',extra={})=>({id,coachId:'c',date,start,end,location,booked:false,...extra});
const input=(slots,p=planning)=>({slots,planning:p,blocked:[],model:captureAvailabilityModel(slots,p,[]),coachId:'c',today:'2035-01-01',currentMinute:0,locations:['A','B','Zoom'],lesson:{id:'L',name:'Lesson',duration:30,price:80},createId:()=>`paste-${++serial}`});
const clip=copyAvailabilitySelection([row('s',day,'09:17','09:42','B',{note:'exact'}),row('s2',day,'10:13','10:31','Zoom')],'c',[{date:day,start:'09:00',end:'11:00'}]);
const neverCopy={id:'booked-source',coachId:'c',date:day,start:'09:42',end:'10:13',location:'A',booked:true,status:'Booked',student:{email:'private@test',name:'Never copy'},lessonPrice:188.88,unknown:{secret:true}};
const sanitized=copyAvailabilitySelection([neverCopy,{...neverCopy,id:'unbooked',booked:false,start:'09:17',end:'09:42',note:'public note'}],'c',[{date:day,start:'09:00',end:'11:00'}]);
assert.equal(sanitized.clipboard.ranges.length,1);assert.deepEqual(Object.keys(sanitized.clipboard.ranges[0]).sort(),['date','end','location','note','start']);assert(!JSON.stringify(sanitized.clipboard).includes('private@test'));
assert(clip.ok);assert.equal(clip.clipboard.version,2);assert.deepEqual(clip.clipboard.footprint,[{date:day,start:'09:00',end:'11:00'}]);
const original=[row('target','2035-01-09','08:00','13:00','A',{unknown:{keep:true},note:'outside'}),row('other','2035-01-09','08:00','13:00','A',{coachId:'other'})];
const before=JSON.stringify(original), copied=JSON.stringify(clip);
const command={kind:'paste',clipboard:clip.clipboard,target:{date:'2035-01-09',start:'09:00'}};
const result=buildCalendarAvailabilityEdit({...input(original),command});assert(result.ok,result.message);
assert.equal(JSON.stringify(original),before);assert.equal(JSON.stringify(clip),copied);
assert(result.slots.includes(original[1]));
const own=result.slots.filter(r=>r.coachId==='c');
assert.deepEqual(own.map(r=>[r.start,r.end,r.location]),[['08:00','09:00','A'],['09:17','09:42','B'],['10:13','10:31','Zoom'],['11:00','13:00','A']]);
assert(own.filter(r=>r.location==='A').every(r=>r.unknown.keep&&r.note==='outside'));
assert.equal(own.find(r=>r.location==='B').note,'exact');
assert(!result.planning.dateOverrides.some(r=>r.kind==='rest'),'Supply blanks never create fake rest locks');
const reloaded=decodeSchedule(serializeSlots(result.slots,{scheduling:result.planning})).slots;
assert.deepEqual(reloaded.map(r=>[r.start,r.end,r.location]),result.slots.map(r=>[r.start,r.end,r.location]));
assert(!underlyingAvailabilityTimetable(reloaded,result.planning,[],'c','2035-01-09','2035-01-09').some(r=>r.start<'09:17'&&r.end>'09:00'));
// Disconnected selections include exactly their union, never the hole or day2.
const sparse=copyAvailabilitySelection([],'c',[{date:day,start:'09:00',end:'10:00'},{date:day,start:'11:00',end:'12:00'},{date:'2035-01-10',start:'09:00',end:'10:00'}]);assert(sparse.ok);assert.equal(sparse.clipboard.ranges.length,0);
const sparseRows=[row('d1','2035-12-30','08:00','13:00'),row('d2','2035-12-31','08:00','13:00'),row('d3','2036-01-01','08:00','13:00')];
const blank=buildCalendarAvailabilityEdit({...input(sparseRows),command:{kind:'paste',clipboard:sparse.clipboard,target:{date:'2035-12-30',start:'09:00'}}});assert(blank.ok);
assert(blank.slots.includes(sparseRows[1]));assert(blank.slots.some(r=>r.date==='2035-12-30'&&r.start==='10:00'&&r.end==='11:00'));assert(!blank.slots.some(r=>r.date==='2036-01-01'&&r.start<'10:00'&&r.end>'09:00'));
assert.equal(copyAvailabilitySelection([],'c',[]).ok,false);
// A booked interval can lie in copied content or blank; immutable facts win.
for(const [start,end,expectOpen] of [['09:20','09:35',true],['09:45','10:00',false]]){
 const reserved=reserveBooking([row('under','2035-01-09','08:00','13:00')],{id:'book',coachId:'c',date:'2035-01-09',start,end,location:'A',booked:true,status:'Booked',student:{name:'Keep',unknown:1},lessonPrice:188.88,unknown:{priceHistory:true}});
 const edited=buildCalendarAvailabilityEdit({...input(reserved.slots),command});assert(edited.ok);assert.strictEqual(edited.slots.find(r=>r.booked),reserved.booking);
 assert(!edited.slots.some(r=>!r.booked&&r.start<end&&r.end>start));
 const cancelled=cancelBookingInSchedule(edited.slots,'book',{role:'student',name:'Keep'},{now:new Date('2035-01-01'),createId:()=>`cancel-${++serial}`,calendarStep:30});
 const supply=underlyingAvailabilityTimetable(applyAvailabilityClosures(cancelled.slots,edited.planning),edited.planning,[],'c','2035-01-09','2035-01-09');
 assert.equal(supply.some(r=>r.start<=start&&r.end>=end),expectOpen);if(expectOpen)assert(supply.some(r=>r.start<=start&&r.end>=end&&r.location==='B'));
}
// Weekly replacement includes old manual openings and has bounded closure masks.
const wp={...planning,templates:[{id:'t',coachId:'c',effectiveFrom:'2035-01-01',workWeek:[{weekday:0,start:'08:00',end:'13:00',location:'A'}]}],dateOverrides:[{id:'manual',coachId:'c',date:next,start:'09:00',end:'11:00',kind:'open',source:'manual',location:'A'}]};
const weekly=buildCalendarAvailabilityEdit({...input([row('w1',day,'08:00','13:00'),row('w2',next,'08:00','13:00'),row('w3','2035-01-22','08:00','13:00')],wp),command:{...command,target:{date:day,start:'09:00'},scope:{mode:'weekly',start:day,end:next}}});assert(weekly.ok,weekly.message);
assert(!weekly.slots.some(r=>r.date===next&&r.start<'09:17'&&r.end>'09:00'));assert(weekly.slots.some(r=>r.date===next&&r.location==='B'));
assert(weekly.slots.some(r=>r.date==='2035-01-22'&&r.start==='08:00'&&r.end==='13:00'));
assert(weekly.planning.dateOverrides.filter(r=>r.kind==='availability-closure').every(r=>r.recurrence==='once'&&r.date<=next));
assert.deepEqual(weeklyAvailabilityTimetable(weekly.slots,weekly.planning,'c','2035-01-22').map(r=>[r.start,r.end,r.location]),[['08:00','13:00','A']]);
assert(weekly.planning.templates.some(t=>t.effectiveFrom===day&&t.effectiveUntil===next&&t.workWeek.some(r=>r.start==='09:17'&&r.location==='B')));
// Protections apply to blank footprint as well, with whole operation refusal.
for(const field of ['locks','blocks','dateOverrides']){
 const blocked={...planning,[field]:[{id:'protected',coachId:'c',date:'2035-01-09',start:'09:01',end:'09:05',kind:'rest',location:'Unavailable',locked:true}]};
 assert.equal(buildCalendarAvailabilityEdit({...input(original,blocked),command}).reason,'protected');
}
assert.equal(buildCalendarAvailabilityEdit({...input(original),command:{...command,target:{date:'2035-01-09',start:'23:30'}}}).ok,false);
assert.equal(buildCalendarAvailabilityEdit({...input(original),command:{...command,scope:{mode:'dates',start:'2035-01-10',end:'2035-01-11'}}}).ok,false);
console.log('Paste replacement PASS: explicit footprint/blank/disconnected selections, multi-day/year/minutes, outside unknowns, booking-in-content/blank cancel recovery, bounded weekly/template/manual overrides and protected refusal; immutable inputs.');
