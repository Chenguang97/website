import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { openProductStore } from '../server/product/store.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { setup, users, profile, date } from './product-domain-support/fixture.mjs';
import { resolveCancellationLeadMinutes } from '../js/domain/booking-policy.mjs';

const directory=await mkdtemp('/private/tmp/product-policy-validation-');
const passwordHash=await hashPassword('SyntheticPolicy2026!');
let serial=0;
function fixture(value) {
 const store=openProductStore({databasePath:`${directory}/${++serial}.sqlite`});
 for(const user of users)store.createUser({...user,passwordHash});
 const data=setup().store.readWorkspace().data;
 if(value!==undefined)data.coachProfiles.coach1.cancellationLeadMinutes=value;
 const booking={id:'existing',coachId:'coach1',studentUserId:'s1',date,start:'09:00',end:'09:30',location:'A',availabilityLocation:'A',booked:true,status:'Booked',lessonId:'l30',lessonName:'Historical',lessonDuration:30,lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{keep:true}},unknown:{keep:[1]}};
 data.slots=[booking];
 store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));
 const service=createDomainService({store,timeZone:'America/Phoenix'});
 const command=(actor,type,payload,now=new Date('2035-01-01T15:00:00Z'))=>service.execute(store.findUserById(actor),{id:`command-${++serial}`,expectedRevision:store.readWorkspace().revision,type,payload},now);
 return {store,service,command,booking:store.readWorkspace().data.slots[0]};
}
const start=Date.parse('2035-01-08T16:00:00Z');
const variants=[undefined,null,false,true,'',' ',[],[0],{}, {minutes:0},0,'0',120,'120',0.5,'0.5',-1,'-1',NaN,Infinity];
try {
 for(const value of variants)for(const actor of ['s1','c1']) {
  const {store,command,booking}=fixture(value);
  try {
   const raw=store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes;
   const allowed=resolveCancellationLeadMinutes(raw)<=1;
   const before=store.readWorkspace(),audit=store.listAudit().length;
   if(allowed) {
    const result=command(actor,'cancel-booking',{bookingId:booking.id},new Date(start-60000));
    assert(result.ok);
    const cancelled=store.readWorkspace().data.slots.find(row=>row.id===booking.id);
    assert.equal(cancelled.lessonPrice,127.25);assert.equal(cancelled.studentUserId,'s1');assert.deepEqual(cancelled.student,booking.student);assert.deepEqual(cancelled.unknown,booking.unknown);
    command(actor,'undo-booking',{token:result.result.undoToken},new Date(start-60000));
    assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking.id),booking);
   } else {
    assert.throws(()=>command(actor,'cancel-booking',{bookingId:booking.id},new Date(start-60000)),error=>error.code==='cancellation-policy'&&error.status===409);
    assert.deepEqual(store.readWorkspace(),before);assert.equal(store.listAudit().length,audit);
   }
   assert.deepEqual(store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes,raw);
  } finally {store.close();}
 }
 for(const value of [undefined,null,false,' ',[],{},0,'0',120,120.25,'0.5'])for(const delta of [-1,0,1]) {
  const {store,command,booking}=fixture(value);
  try {
   const raw=store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes;
   const at=new Date(start-resolveCancellationLeadMinutes(raw)*60000+delta);
   if(delta>0)assert.throws(()=>command('s1','cancel-booking',{bookingId:booking.id},at),error=>error.code==='cancellation-policy');
   else assert(command('s1','cancel-booking',{bookingId:booking.id},at).ok);
  } finally {store.close();}
 }
 // New bad field values are atomic failures, including NaN before JSON copies
 // can turn it into null. Existing exact malformed JSON is compatible only.
 for(const value of [null,false,true,'',' ',[],[0],{}, {minutes:0},-1,'-1',NaN,Infinity,undefined]) {
  const {store,command}=fixture(undefined);
  try {
   const before=store.readWorkspace(),audit=store.listAudit().length;
   assert.throws(()=>command('c1','save-profile',{profile:{cancellationLeadMinutes:value}}),error=>error.status===422);
   assert.deepEqual(store.readWorkspace(),before);assert.equal(store.listAudit().length,audit);
  } finally {store.close();}
 }
 for(const value of [null,false,true,'',' ',[],[0],{}, {a:1,b:[2]},-1]) {
  const {store,command,booking}=fixture(value);
  try {
   command('c1','save-profile',{profile:{name:'Unrelated edit'}});
   const raw=store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes;
   command('c1','save-profile',{profile:{name:'Round trip',cancellationLeadMinutes:structuredClone(raw)}});
   assert.deepEqual(store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes,raw);
   assert.deepEqual(store.readWorkspace().data.slots[0],booking);
   const changed=raw===null?false:null,before=store.readWorkspace();
   assert.throws(()=>command('c1','save-profile',{profile:{cancellationLeadMinutes:changed}}),error=>error.status===422);
   assert.deepEqual(store.readWorkspace(),before);
  } finally {store.close();}
 }
 {
  const {store,command}=fixture(null);
  try {const before=store.readWorkspace();assert.throws(()=>command('c1','save-profile',{profile:{cancellationLeadMinutes:NaN}}),error=>error.status===422);assert.deepEqual(store.readWorkspace(),before);} finally {store.close();}
 }
 {
  const {store,command}=fixture([]);
  try {const before=store.readWorkspace();assert.throws(()=>command('c1','save-profile',{profile:{cancellationLeadMinutes:new Array(1)}}),error=>error.status===422);assert.deepEqual(store.readWorkspace(),before);} finally {store.close();}
 }
 for(const value of [0,'0',120,120.25,'0.5']) {
  const {store,command}=fixture(undefined);
  try {
   command('c1','save-profile',{profile:{cancellationLeadMinutes:value}});
   assert.equal(store.readWorkspace().data.coachProfiles.coach1.cancellationLeadMinutes,value);
  } finally {store.close();}
 }
 {
  const {store,command,booking}=fixture(null);
  try {
   const cancelled=command('c1','cancel-booking',{bookingId:booking.id});
   const source=store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start===booking.start);
   assert(source);
   const booked=command('s2','book',{slotId:source.id,lessonId:'l30'});
   const latest=store.readWorkspace(),audit=store.listAudit().length;
   assert.throws(()=>command('c1','undo-booking',{token:cancelled.result.undoToken}),error=>error.status===409);
   assert.deepEqual(store.readWorkspace(),latest);assert.equal(store.listAudit().length,audit);
   assert.equal(latest.data.slots.find(row=>row.id===booked.result.bookingId).studentUserId,'s2');
  } finally {store.close();}
 }
 console.log('Cancellation actual SQLite PASS: invalid legacy fallback/student+coach enforcement, zero/string/fraction exact cutoffs, cancel+undo owner/price/unknown preservation, atomic bad-profile rejection and unchanged-legacy roundtrip. No TCP.');
} finally {await rm(directory,{recursive:true,force:true});}
