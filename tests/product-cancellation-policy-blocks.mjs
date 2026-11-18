import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { openProductStore } from '../server/product/store.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { addCalendarDays } from '../js/domain/calendar-date.mjs';
import { setup, users, date } from './product-domain-support/fixture.mjs';

const directory=await mkdtemp('/private/tmp/product-block-reason-');
const store=openProductStore({databasePath:directory+'/blocks.sqlite'});
try {
 const passwordHash=await hashPassword('SyntheticBlockReason2026!');
 for(const user of users)store.createUser({...user,passwordHash});
 const data=setup().store.readWorkspace().data;
 const booking={id:'protected',coachId:'coach1',studentUserId:'s1',date,start:'09:00',end:'09:30',location:'A',availabilityLocation:'A',booked:true,status:'Booked',lessonId:'l30',lessonName:'Original lesson',lessonDuration:30,lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{keep:1}},unknown:{keep:[1]}};
 data.slots=[booking,{id:'supply',coachId:'coach1',date,start:'09:30',end:'17:00',location:'A',booked:false}];
 const original={id:'block-0',coachId:'coach1',date,start:'17:00',end:'18:00',note:'Existing note',reason:'Existing reason',unknown:{keep:[1,2]}};
 data.blockedExceptions=[original];
 store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));
 const service=createDomainService({store,timeZone:'America/Phoenix'}),coach=store.findUserById('c1');
 let serial=0;
 const openSlots=[{id:'supply',date,start:'09:30',end:'17:00',location:'A'}];
 function publish(blockedExceptions) {
  return service.execute(coach,{id:`publish-${++serial}`,expectedRevision:store.readWorkspace().revision,type:'publish-availability',payload:{openSlots,blockedExceptions}},new Date('2035-01-01T15:00:00Z'));
 }
 const blocks=Array.from({length:84},(_,index)=>({id:`block-${index}`,date:addCalendarDays(date,index),start:'17:00',end:'18:00',reason:'不可预约时间'}));
 publish(blocks);
 let stored=store.readWorkspace().data;
 assert.equal(stored.blockedExceptions.length,84);
 assert(stored.blockedExceptions.every(row=>row.reason==='不可预约时间'));
 assert.equal(stored.blockedExceptions[0].note,original.note);assert.deepEqual(stored.blockedExceptions[0].unknown,original.unknown);
 const updated=blocks.map((row,index)=>({...row,...(index===0?{reason:'later'}:{}),...(index===1?{note:'Explicit new note'}:{})}));
 publish(updated);
 stored=store.readWorkspace().data;
 assert.equal(stored.blockedExceptions[0].reason,'later');assert.equal(stored.blockedExceptions[0].note,original.note);assert.deepEqual(stored.blockedExceptions[0].unknown,original.unknown);
 assert.equal(stored.blockedExceptions[1].note,'Explicit new note');
 const omitted=updated.map((row,index)=>{const value={...row};if(index===0)delete value.reason;return value;});
 publish(omitted);
 assert.equal(store.readWorkspace().data.blockedExceptions[0].reason,'later','Omitting reason retains existing field');
 for(const valid of ['', 'x'.repeat(2000)]) {
  publish(updated.map((row,index)=>index===0?{...row,reason:valid}:row));
  assert.equal(store.readWorkspace().data.blockedExceptions[0].reason,valid);
 }
 for(const invalid of [null,false,0,[],{},undefined,'x'.repeat(2001)]) {
  const before=store.readWorkspace(),audits=store.listAudit().length;
  assert.throws(()=>publish(updated.map((row,index)=>index===0?{...row,reason:invalid}:row)),error=>error.status===422&&error.code==='invalid');
  assert.deepEqual(store.readWorkspace(),before);assert.equal(store.listAudit().length,audits);
 }
 assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking.id),booking);
 console.log('Blocked reason actual SQLite PASS: twelve-week84 blocks/new Chinese label/later update/optional omission/0..2000 string, atomic invalid-type/length rejection, note+unknown and booking price/owner preserved. No TCP.');
} finally {store.close();await rm(directory,{recursive:true,force:true});}
