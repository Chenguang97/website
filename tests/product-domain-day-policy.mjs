import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {openProductStore} from '../server/product/store.mjs';
import {hashPassword} from '../server/product/auth.mjs';
import {createDomainService} from '../server/product/domain-service.mjs';
import {createProductApi} from '../server/product/product-api.mjs';
import {setup,config,open,users,date,now} from './product-domain-support/fixture.mjs';
import {checkScheduledBooking} from '../js/domain/booking-feasibility.mjs';
import {daySchedulingConfig} from '../js/domain/schedule-review.mjs';
const directory=await mkdtemp('/private/tmp/day-policy-');
const passwordHash=await hashPassword('SyntheticDayPolicy2026!');let serial=0;
const lunch=(mode='fixed',start='12:00',end='13:00')=>({mode,start,end,duration:60});
const policy=(value,day=date,coachId='coach1')=>({id:`policy-${++serial}`,coachId,date:day,kind:'lunch-policy',lunch:value,unknown:{retain:true}});
const booked=(id,start,end,location='A',day=date)=>({id,coachId:'coach1',date:day,start,end,location,availabilityLocation:location,booked:true,status:'Booked',studentUserId:'s1',lessonId:'l30',lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{retain:true}},unknown:{keep:[1]}});
function fixture(global,overrides=[],extra={}) {
 const rules={...config(),lunch:global};
 const store=openProductStore({databasePath:`${directory}/${++serial}.sqlite`});for(const user of users)store.createUser({...user,passwordHash});
 const data=setup({scheduling:{configs:{coach1:rules,coach2:rules},dateOverrides:overrides},...extra}).store.readWorkspace().data;
 store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));const service=createDomainService({store});
 const command=(actor,type,payload,at=now)=>service.execute(store.findUserById(actor),{id:`command-${++serial}`,expectedRevision:store.readWorkspace().revision,type,payload},at);
 return {store,service,command,rules};
}
const supply=(start='09:00',end='17:00')=>({date,start,end,location:'A'});
function rejectAtomic(f,fn,code='lunch') {
 const before=f.store.readWorkspace();assert.throws(fn,error=>error.code===code);assert.deepEqual(f.store.readWorkspace(),before);
}
try {
 for(const [global,dated,allowed] of [[lunch(),lunch('none'),true],[lunch('none'),lunch(),false],[lunch(),lunch('fixed','13:00','14:00'),true]]) {
  const f=fixture(global,[policy(dated)]);
  try {
   const data=f.store.readWorkspace().data;
   const pure=checkScheduledBooking({candidate:{id:'candidate',coachId:'coach1',date,start:'12:15',end:'12:45',location:'A'},bookings:data.slots,availability:data.slots,requireOpen:true,config:daySchedulingConfig(f.rules,data.scheduling,'coach1',date)});
   assert.equal(pure.allowed,allowed);
   const offers=f.service.availability(f.store.findUserById('s1'),{date,coachId:'coach1',duration:30},now).slots;
   assert.equal(offers.some(row=>row.start==='12:15'),allowed);
   if(allowed) {
    const result=f.command('s1','book',{slotId:'open1',lessonId:'l30',start:'12:15'});const booking=f.store.readWorkspace().data.slots.find(row=>row.id===result.result.bookingId);
    assert.equal(booking.start,'12:15');
    const blocks=f.store.readWorkspace().data.scheduling.blocks.filter(row=>row.source==='lunch');
    assert.equal(blocks.length,dated.mode==='none'?0:1);if(blocks.length)assert.equal(blocks[0].start,dated.start);
    f.command('c1','publish-availability',{openSlots:[],planning:{dateOverrides:data.scheduling.dateOverrides}});
    assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===booking.id),booking);
   } else rejectAtomic(f,()=>f.command('s1','book',{slotId:'open1',lessonId:'l30',start:'12:15'}));
  }finally{f.store.close();}
 }
 // Wrong date/coach never grants a lunch bypass; policy ownership is immutable.
 for(const override of [policy(lunch('none'),'2035-01-09'),policy(lunch('none'),date,'coach2')]) {
  const f=fixture(lunch(),[override]);try {rejectAtomic(f,()=>f.command('s1','book',{slotId:'open1',lessonId:'l30',start:'12:15'}));}finally{f.store.close();}
 }
 for(const bad of [undefined,null,{},[],{mode:'bad'},{mode:'fixed',start:'13:00',end:'12:00'},{mode:'flexible',start:'12:00',end:'13:00',duration:90}]) {
  const f=fixture(lunch('none'));try {rejectAtomic(f,()=>f.command('c1','publish-availability',{openSlots:[supply()],planning:{dateOverrides:[policy(bad)]}}),'config');}finally{f.store.close();}
 }
 {
  const f=fixture(lunch('none'));try {
   rejectAtomic(f,()=>f.command('c1','publish-availability',{openSlots:[supply()],planning:{dateOverrides:[policy(lunch('none')),policy(lunch())]}}),'config');
   rejectAtomic(f,()=>f.command('c1','publish-availability',{openSlots:[supply()],planning:{blocks:[policy(lunch('none'))]}}),'invalid');
   rejectAtomic(f,()=>f.command('c1','publish-availability',{openSlots:[supply()],planning:{dateOverrides:[policy(lunch('none'),date,'coach2')]}}),'forbidden');
   rejectAtomic(f,()=>f.command('s1','publish-availability',{openSlots:[supply()],planning:{dateOverrides:[policy(lunch('none'))]}}),'forbidden');
  }finally{f.store.close();}
 }
 // Move and final agreement use the same effective day rule as direct booking.
 for(const global of [lunch(),lunch('none')]) {
  const dated=global.mode==='none'?lunch():lunch('none');const original=booked('original','09:00','09:30');
  const f=fixture(global,[policy(dated)],{slots:[original,open('later','11:00','15:00')]});
  try {
   const move=()=>f.command('s1','modify-booking',{bookingId:'original',slotId:'later',start:'12:15',lessonId:'l30'});
   if(dated.mode==='none')assert(move().ok);else rejectAtomic(f,move);
  }finally{f.store.close();}
  const g=fixture(global,[policy(dated)],{slots:[original,open('later','11:00','15:00')]});
  try {
   const id=g.command('s1','create-request',{coachId:'coach1',bookingId:'original',proposal:{date,start:'12:15',end:'12:45',location:'A',lessonId:'l30',price:73.25}}).result.requestId;
   const accept=()=>g.command('c1','accept-request',{requestId:id,proposalVersion:1});
   if(dated.mode==='none'){assert(accept().ok);assert.equal(g.store.readWorkspace().data.slots.find(row=>row.id==='original').lessonPrice,73.25);}else rejectAtomic(g,accept);
  }finally{g.store.close();}
 }
 // Undo restoration consumes the effective policy, including preserved legacy
 // appointments that may no longer be restorable under today's constraints.
 for(const allowed of [true,false]) {
  const global=allowed?lunch():lunch('none');const dated=allowed?lunch('none'):lunch();
  const original=booked('undo-existing','12:15','12:45');
  const f=fixture(global,[policy(dated)],{slots:[original]});try {
   const cancelled=f.command('s1','cancel-booking',{bookingId:original.id});
   const undo=()=>f.command('s1','undo-booking',{token:cancelled.result.undoToken});
   if(allowed){assert(undo().ok);assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===original.id),original);}else rejectAtomic(f,undo);
  }finally{f.store.close();}
 }
 // API dispatch carries actual dated failure, no TCP/auth-browser claim.
 {
  const f=fixture(lunch('none'),[policy(lunch())]);try {
   let status,body;await createProductApi()({req:{method:'POST',headers:{'idempotency-key':'api'},productBody:{id:'api',expectedRevision:1,type:'book',payload:{slotId:'open1',start:'12:15',lessonId:'l30'}}},res:{writeHead(value){status=value;},end(value){body=JSON.parse(value);}},url:new URL('https://test.local/api/commands'),user:f.store.findUserById('s1'),store:f.store,now});
   assert.equal(status,409);assert.equal(body.code,'lunch');
  }finally{f.store.close();}
 }
 // Existing coverage already includes future BOOKING-ONLY days on global edits.
 for(const mode of ['gap','prep']) {
  const rules=config();const rows=mode==='gap'?[booked('a','09:00','09:30'),booked('b','09:30','10:00')]:[booked('z','10:00','10:30','Zoom')];
  rules.onlinePreparationMinutes=mode==='prep'?15:0;
  const blocks=mode==='prep'?[{id:'prep',coachId:'coach1',date,start:'09:45',end:'10:00',kind:'rest',source:'online-preparation',relatedBookingIds:['z'],locked:true}]:[];
  const f=fixture(lunch('none'),[],{slots:rows,scheduling:{configs:{coach1:rules},blocks}});
  try {
   const updated={...rules,...mode==='gap'?{sameRinkGap:9}:{onlinePreparationMinutes:20}};
   const before=f.store.readWorkspace();
   assert.throws(()=>f.command('c1','publish-availability',{openSlots:[],config:updated}),error=>error.code==='schedule'&&error.details.issues.some(issue=>issue.code===(mode==='gap'?'class-gap':'online-preparation')));
   assert.deepEqual(f.store.readWorkspace(),before);
  }finally{f.store.close();}
 }
 {
  const history=[booked('past-a','09:00','09:30','A','2034-12-31'),booked('past-b','09:30','10:00','A','2034-12-31')];
  const f=fixture(lunch('none'),[],{slots:history});try {f.command('c1','publish-availability',{openSlots:[],config:{...config(),sameRinkGap:9}});assert.deepEqual(f.store.readWorkspace().data.slots,history);}finally{f.store.close();}
 }
 // Already-started same-day history is not revalidated retroactively. Its
 // location/time remains an anchor when a FUTURE course needs a connection.
 for(const futureConflict of [false,true]) {
  const history=[booked('past-a','09:00','09:30'),booked('past-b','09:30','10:00')];
  if(futureConflict)history.push(booked('future-a','12:00','12:30'),booked('future-b','12:30','13:00'));
  const f=fixture(lunch('none'),[],{slots:[...history,open('started-supply','08:00','08:30')]});try {
   const submit=()=>f.command('c1','publish-availability',{openSlots:[supply('14:00','15:00')],config:{...config(),sameRinkGap:9}},new Date(date+'T18:00:00Z'));
   if(futureConflict)rejectAtomic(f,submit,'schedule');else assert(submit().ok);
   for(const row of history)assert.deepEqual(f.store.readWorkspace().data.slots.find(value=>value.id===row.id),row);
  }finally{f.store.close();}
 }
 // User-facing failure boundary retains date and exact typed reasons, deduped.
 for(const [kind,source,extra,word] of [['rest','manual',{},'休息'],['rest','lunch',{},'午休'],['rest','online-preparation',{relatedBookingIds:['z']},'准备'],['commute','manual',{from:'A',to:'B'},'通勤']]) {
  const rules=config();rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];
  const reserved={id:'reserved',coachId:'coach1',date,start:'12:00',end:'12:30',kind,source,...extra};
  const f=fixture(lunch('none'),[],{scheduling:{configs:{coach1:rules},blocks:[reserved]},slots:[open('offer'),{...booked('foreign','12:00','13:00'),coachId:'coach2',student:{email:'FOREIGN-SECRET'}}]});
  try {
   assert.throws(()=>f.command('c1','publish-availability',{openSlots:[supply('12:00','12:30')]}),error=>{
    assert.equal(error.code,'schedule');assert(error.message.includes(date));assert(error.message.includes(word));assert(error.message.includes('已有预约保持不变'));assert(!error.message.includes('FOREIGN'));assert.equal(error.details.messages.length,new Set(error.details.messages).size);return true;
   });
  }finally{f.store.close();}
 }
}finally{await rm(directory,{recursive:true,force:true});}
console.log('Day policy PASS actual SQLite/API: pure comparison, query/book/move/agreement/undo/settlement/publication, none/alternative/fixed, date/coach isolation, raw invalid/duplicate/foreign rejection, booking-only global gap/prep coverage, past dates preserved, typed date-aware safe messages.');
