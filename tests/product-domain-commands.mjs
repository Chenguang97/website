import assert from 'node:assert/strict';
import { setup, open, now, date, profile, config } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
const error=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
{
  const {store,service,command}=setup();
  const initial=signature(store.inspect());
  const result=command('s1','book',{slotId:'open1',lessonId:'l30'});
  assert.equal(result.result.externalNotification,false);
  const booked=store.readWorkspace().data.slots.find(row=>row.id===result.result.bookingId);
  assert.equal(booked.lessonPrice,60);assert.equal(booked.studentUserId,'s1');assert.equal(booked.student.email,'one@test.local');
  error(()=>command('s2','cancel-booking',{bookingId:booked.id}),'forbidden');
  error(()=>command('c2','cancel-booking',{bookingId:booked.id}),'forbidden');
  error(()=>command('a1','cancel-booking',{bookingId:booked.id}),'forbidden');
  error(()=>command('s1','book',{slotId:'open2',lessonId:'l30'}),'student-conflict');
  error(()=>command('s2','book',{slotId:'open2',lessonId:'l30',price:1}),'invalid-field');
  const cancelled=command('s1','cancel-booking',{bookingId:booked.id});
  assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booked.id).status,'Cancelled');
  command('s1','undo-booking',{token:cancelled.result.undoToken});
  assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booked.id).status,'Booked');
  assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booked.id).lessonPrice,60);
  const student=service.bootstrap(store.findUserById('s2'),now);
  const json=JSON.stringify(student);
  assert(!json.includes('one@test.local'));assert(!json.includes('PRIVATE-MEMO'));assert(!json.includes('SECRET-HASH'));assert(!json.includes('PRIVATE-SUPPLY'));
  assert(student.data.slots.some(row=>row.status==='Busy'&&row.id.startsWith('busy-')));
  assert(!json.includes('consumedAvailabilitySlots'));
  assert.notEqual(signature(store.inspect()),initial);
}
{
  const {command,store,service}=setup();const rev=store.readWorkspace().revision;
  const first=command('s1','book',{slotId:'open1',lessonId:'l30'},{id:'stable',revision:rev});
  assert.deepEqual(command('s1','book',{slotId:'open1',lessonId:'l30'},{id:'stable',revision:rev}),first);
  error(()=>command('s1','book',{slotId:'open2',lessonId:'l30'},{id:'stable',revision:rev}),'idempotency-conflict');
  error(()=>command('s2','book',{slotId:'open2',lessonId:'l30'},{revision:rev}),'revision-conflict');
  const before=signature(store.inspect());error(()=>command('s1','book',{slotId:'missing',lessonId:'l30'}),'not-open');assert.equal(signature(store.inspect()),before);
  const coachData=service.bootstrap(store.findUserById('c1'),now).data;
  assert.deepEqual(Object.keys(coachData.coachProfiles),['coach1']);assert(coachData.slots.every(row=>row.coachId==='coach1'));
  assert.equal(JSON.stringify(service.publicCoach('coach1')).includes('privateMemo'),false);
}
{
  const {command,store}=setup();const record=command('s1','book',{slotId:'open1',lessonId:'l30'});
  const booked=store.readWorkspace().data.slots.find(row=>row.id===record.result.bookingId);
  const cutoff=new Date('2035-01-07T16:00:00Z');
  error(()=>command('s1','cancel-booking',{bookingId:booked.id},{now:new Date(cutoff.getTime()+1)}),'cancellation-policy');
  command('s1','cancel-booking',{bookingId:booked.id},{now:cutoff});
}
for(const lead of [0,120,1800]) {
  const p=profile();p.cancellationLeadMinutes=lead;
  const {command,store}=setup({coachProfiles:{coach1:p,coach2:profile()}});
  const booked=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
  const cutoff=new Date(Date.parse('2035-01-08T16:00:00Z')-lead*60000);
  error(()=>command('c1','cancel-booking',{bookingId:booked},{now:new Date(cutoff.getTime()+1)}),'cancellation-policy');
  command('c1','cancel-booking',{bookingId:booked},{now:cutoff});
}
{
  const {command}=setup({slots:[open('near','10:00','12:00','A','coach1','2035-01-01')]});
  error(()=>command('s1','book',{slotId:'near',lessonId:'l30'},{now:new Date(now.getTime()+1)}),'booking-lead');
  command('s1','book',{slotId:'near',lessonId:'l30'},{now});
}
{
  const {command,store}=setup();
  const booked=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
  const before=store.readWorkspace().data.slots.find(row=>row.id===booked);
  error(()=>command('c1','create-unavailable',{date,start:'09:00',end:'10:00'}),'booking-protected');
  const payload={openSlots:[{id:'replacement',date,start:'09:00',end:'17:00',location:'A'}]};
  command('c1','publish-availability',payload);
  assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booked),before);
  const p=profile();p.lessonOptions[0].price=99;
  command('c1','save-profile',{profile:p});assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booked).lessonPrice,60);
}
console.log('Product domain commands PASS: authority/roles/privacy, saved prices, receipts/stale/rollback, default+override cancellation exact cutoffs, 120min lead, publish/unavailable protection and undo.');
for(const mapped of [null,undefined]) {
 const legacy={id:'legacy-owned-by-coach',coachId:'coach1',date,start:'09:00',end:'09:30',location:'A',booked:true,status:'Booked',lessonId:'l30',lessonName:'Historical30',lessonDuration:30,lessonPrice:45,student:{name:'Legacy person',phone:'555-test',customContact:{preserve:[1]}},unknown:{preserve:true},...(mapped===null?{studentUserId:null}:{})};
 const {command,store}=setup({slots:[legacy,open('move','11:00','12:00')]});
 command('c1','modify-booking',{bookingId:legacy.id,slotId:'move',attendeeName:'Edited legacy person',note:'Explicit note'});
 const moved=store.readWorkspace().data.slots.find(row=>row.id===legacy.id);
 assert.equal(moved.studentUserId,mapped);
 assert.equal(Object.hasOwn(moved,'studentUserId'),mapped===null);
 assert(!Object.hasOwn(moved.student,'email'),'Missing legacy email must not become coach email');
 assert.deepEqual(moved.student,{...legacy.student,name:'Edited legacy person',note:'Explicit note'});
 assert.equal(moved.lessonPrice,45);assert.deepEqual(moved.unknown,legacy.unknown);
}
{
 const legacy={id:'mapped-contact',coachId:'coach1',date,start:'09:00',end:'09:30',location:'A',booked:true,status:'Booked',studentUserId:'s1',lessonId:'l30',lessonPrice:35,student:{name:'Original',email:'original-contact@test.local',note:'Prior note',phone:'keep-phone',unknown:{keep:[2]}}};
 const {command,store}=setup({slots:[legacy]});
 command('s1','modify-booking',{bookingId:legacy.id,attendeeName:'Allowed attendee',note:'Updated note'});
 const updated=store.readWorkspace().data.slots.find(row=>row.id===legacy.id);
 assert.equal(updated.studentUserId,'s1');assert.deepEqual(updated.student,{...legacy.student,name:'Allowed attendee',note:'Updated note'});
 error(()=>command('s1','modify-booking',{bookingId:legacy.id,studentUserId:'s2'}),'invalid-field');
 error(()=>command('s1','modify-booking',{bookingId:legacy.id,email:'spoof@test.local'}),'invalid-field');
}
console.log('Product legacy contact compatibility PASS: coach moves unclaimed null/missing ownership without claiming/email invention; mapped student contact edits preserve original email and unknown fields.');

{
 const historical={id:'catalog-history',coachId:'coach1',date,start:'09:00',end:'09:30',location:'A',booked:true,status:'Booked',studentUserId:'s1',lessonId:'l30',lessonName:'Historical name',lessonDuration:30,lessonPrice:35,student:{name:'Existing',email:'historical@test.local'}};
 const {command,store}=setup({slots:[historical,open('short-move','11:00','11:30')]});
 const changed=profile();changed.lessonOptions[0]={...changed.lessonOptions[0],name:'New catalog name',duration:45,price:99};
 command('c1','save-profile',{profile:changed});
 command('s1','modify-booking',{bookingId:historical.id,slotId:'short-move'});
 const moved=store.readWorkspace().data.slots.find(row=>row.id===historical.id);
 assert.equal(moved.end,'11:30');assert.equal(moved.lessonDuration,30);assert.equal(moved.lessonPrice,35);assert.equal(moved.lessonName,'Historical name');
}
console.log('Product lesson snapshot compatibility PASS: moving unchanged historical lesson retains occupied duration/name/price after saved catalog edit.');
