import assert from 'node:assert/strict';
import { createSchedulingConfig } from '../js/domain/scheduling-config.mjs';
import { compileSafeContextAvailability } from '../js/domain/scheduling-context.mjs';
import { compileAvailabilitySubmission, compileAvailabilityPublication } from '../js/domain/availability-publication.mjs';
import { rebaseScheduleReceipt } from '../js/domain/service-receipt.mjs';
import { createOptimizationSlot, createAvailabilitySlot } from '../js/domain/availability-slot.mjs';
import { subtractAvailability } from '../js/domain/availability-ranges.mjs';

const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const date='2035-01-08',coachId='coach',actorId='account';
const config=createSchedulingConfig(['A']);config.enabled=true;config.workHoursSource='availability';config.sameRinkGap=0;
config.lunch={mode:'fixed',start:'12:00',end:'13:00',duration:60};
const planning={configs:{[coachId]:config},generatedConfigFingerprints:{},locks:[],blocks:[],dateOverrides:[],templates:[],suggestions:[]};
const profile={servedRinks:['A'],lessonOptions:[{id:'first45',name:'First',duration:45,price:90},{id:'preferred30',name:'Other',duration:30,price:60}]};
const source={id:'__proto__',coachId,date,start:'09:00',end:'16:00',location:'A',availabilityLocation:'A',booked:false,unknown:{saved:true},note:'original'};
const booking={id:'booking',coachId,date,start:'10:00',end:'10:30',location:'A',booked:true,status:'Booked',lessonPrice:127.25,unknown:{booking:true}};
const context=freeze({slots:[source,booking],planning,blocked:[],config,profile,today:'2035-01-01',now:new Date('2035-01-01T08:00:00'),calendarStep:30,fullDayEnd:'24:00'});
const before=JSON.stringify(context);
const compiled=compileSafeContextAvailability(context,[date],coachId);
assert.equal(JSON.stringify(context),before);
assert(compiled.closedMinutes>0);
assert.equal(Object.getPrototypeOf(compiled.metadataSources),Object.prototype);
for(const row of compiled.slots.filter(row=>!row.booked)) {
 assert.equal(compiled.metadataSources[row.id],source.id);
 assert.deepEqual(row.unknown,source.unknown);
 assert(row.end<='12:00'||row.start>='13:00');
}
assert.deepEqual(compiled.slots.find(row=>row.id===booking.id),booking);
assert(compiled.slots.filter(row=>!row.booked).every(row=>row.end<='10:00'||row.start>='10:30'));
const draft={slots:[source,booking],scheduling:planning,blockedExceptions:[]};
const calculation=freeze({draft,published:draft,profile,lesson:profile.lessonOptions[1],effectiveConfig:config,actorId,revision:7,clock:{today:context.today,now:context.now},displayKinds:{}});
const accepted=freeze({ok:true,coachId,actorId,basis:7,safe:compiled.slots,metadataSources:compiled.metadataSources,closedMinutes:compiled.closedMinutes});
const rows=compiled.slots.filter(row=>!row.booked).map(({id,date,start,end,location})=>({id,date,start,end,location}));
const payload=freeze({coachId,openSlots:rows});const original=JSON.stringify({calculation,payload,accepted});
const wire=compileAvailabilityPublication(calculation,coachId,payload,accepted);assert(wire.ok);
assert(wire.candidate.openSlots.every(row=>row.metadataSourceId===source.id));
const captured=compileAvailabilitySubmission(calculation,coachId,wire.candidate,accepted);assert(captured.ok);
assert.equal(JSON.stringify({calculation,payload,accepted}),original,'Calculation must not mutate inputs or register/commit anything');
assert(!captured.availability.slots.some(row=>Object.hasOwn(row,'metadataSourceId')));
assert.equal(compileAvailabilitySubmission({...calculation,actorId:'foreign'},coachId,payload,accepted).reason,'safety-scope');
assert.equal(compileAvailabilitySubmission({...calculation,revision:8},coachId,payload,accepted).reason,'safety-stale');
// Unsent local annotation is never swept into an ordinary submitted basis.
const changed={...source,unknown:{newUnsent:true}};
const partial=compileAvailabilitySubmission({...calculation,draft:{...draft,slots:[changed,booking]}},coachId,{openSlots:[{id:source.id,date,start:source.start,end:source.end,location:'A'}]});
assert.deepEqual(partial.availability.slots.find(row=>row.id===source.id).unknown,{saved:true});
// Newly constructed optimization rows have an explicit owner-held display kind.
// A modified unsent price is still not a derived default.
const optimized=createOptimizationSlot({id:'opt',coachId,date,start:'14:00',end:'14:15',location:'A',lesson:profile.lessonOptions[0],planningSource:'generated'});
const optContext={...calculation,draft:{...draft,slots:[optimized]},published:{...draft,slots:[]},displayKinds:{opt:'optimization'}};
const optPayload={openSlots:[{id:'opt',date,start:'14:00',end:'14:15',location:'A',planningSource:'generated'}]};
assert.equal(compileAvailabilitySubmission(optContext,coachId,optPayload).availability.slots[0].lessonPrice,90);
assert(!Object.hasOwn(compileAvailabilitySubmission({...optContext,draft:{...draft,slots:[{...optimized,lessonPrice:91}]}},coachId,optPayload).availability.slots[0],'lessonPrice'));
const range=createAvailabilitySlot({id:'range',coachId,date,start:'14:00',end:'14:30',location:'A',note:'',lesson:profile.lessonOptions[1]});assert.equal(range.lessonPrice,60);
// Common interval arithmetic keeps each record adapter's identity and metadata.
const pieces=subtractAvailability(source,[{date,start:'09:07',end:'09:40'},{date,start:'09:15',end:'09:30'}]);
assert.deepEqual(pieces.map(row=>[row.start,row.end]),[['09:00','09:07'],['09:40','16:00']]);assert(pieces.every(row=>row.id===source.id&&row.unknown===source.unknown));
const next={...draft,slots:[{...booking,lessonPrice:333},...compiled.slots.filter(row=>!row.booked)]};
const rebased=rebaseScheduleReceipt(draft,draft,next);assert.equal(rebased.slots.find(row=>row.id===booking.id).lessonPrice,333,'Confirmed booking facts have priority over editor snapshots');
console.log('Pure publication calculations PASS: immutable complete inputs, explicit source/proto safety, partial metadata, actor/revision isolation, factory defaults vs unsent prices, booking priority and interval adapter identity.');
