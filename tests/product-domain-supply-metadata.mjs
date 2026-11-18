import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {openProductStore} from '../server/product/store.mjs';
import {hashPassword} from '../server/product/auth.mjs';
import {createDomainService} from '../server/product/domain-service.mjs';
import {createProductApi} from '../server/product/product-api.mjs';
import {setup,open,users,date,now} from './product-domain-support/fixture.mjs';

const directory=await mkdtemp('/private/tmp/supply-metadata-');
const passwordHash=await hashPassword('SyntheticMetadata2026!');let serial=0;
const parent=()=>({...open('broad-source','09:00','12:00'),unknown:{preserve:true},note:'Saved source note',planningSource:'manual',lessonId:'old-display',lessonName:'Legacy display',lessonDuration:90,lessonPrice:99999,
 status:'Open',studentUserId:'not-the-new-owner',student:{email:'SOURCE-CONTACT'},studentId:'source-student',bookingId:'old-booking',bookedAt:'old',bookedBy:'old',modifiedAt:'old',cancelledAt:'old',cancelledBy:'old',cancellation:{old:true},notifications:[{old:true}],version:999,specialRequestId:'request',requestId:'request',consumedAvailabilitySlots:[{id:'old'}],history:[{old:true}],bookingHistory:[{old:true}],bookingUndo:[{old:true}],undoToken:'old'});
const fact=()=>({id:'actual',coachId:'coach1',date,start:'15:00',end:'15:30',location:'A',availabilityLocation:'A',booked:true,status:'Booked',studentUserId:'s2',lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{keep:[1]}},unknown:{booking:true}});
function fixture(rows=[parent(),fact()]) {
 const store=openProductStore({databasePath:`${directory}/${++serial}.sqlite`});for(const user of users)store.createUser({...user,passwordHash});const data=setup({slots:rows}).store.readWorkspace().data;store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));const service=createDomainService({store});
 const command=(payload,options={})=>service.execute(store.findUserById(options.actor||'c1'),{id:options.id||`command-${++serial}`,expectedRevision:options.revision??store.readWorkspace().revision,type:options.type||'publish-availability',payload},options.at||now);
 return {store,service,command};
}
const fragment=(id='fragment',extra={})=>({id,date,start:'09:00',end:'09:30',location:'A',metadataSourceId:'broad-source',...extra});
const plain=row=>({id:row.id,date:row.date,start:row.start,end:row.end,location:row.location});
function reject(f,payload,code='metadata-source',options={}) {
 const before=f.store.readWorkspace(),audit=f.store.listAudit();
 assert.throws(()=>f.command(payload,options),error=>error.code===code,code);
 assert.deepEqual(f.store.readWorkspace(),before);assert.deepEqual(f.store.listAudit(),audit,'No partial receipt/audit/business write');
}
try {
 {
  const f=fixture();try {
   const body={openSlots:[fragment('one'),fragment('two',{start:'09:30',end:'10:00',planningSource:'generated'})]};const frozen=structuredClone(body);const before=f.store.readWorkspace();
   const first=f.command(body,{id:'frozen-retry',revision:before.revision});
   assert.deepEqual(body,frozen,'Source/payload not mutated');
   let data=f.store.readWorkspace().data;
   for(const id of ['one','two']) {
    const row=data.slots.find(row=>row.id===id);assert.deepEqual(row.unknown,{preserve:true});assert.equal(row.note,'Saved source note');assert(!Object.hasOwn(row,'metadataSourceId'));assert.equal(row.booked,false);assert.equal(row.coachId,'coach1');assert.equal(row.availabilityLocation,'A');assert.equal(row.lessonPrice,99999,'Display metadata is not a booking price');
    for(const key of ['status','studentUserId','student','studentId','bookingId','bookedAt','bookedBy','modifiedAt','cancelledAt','cancelledBy','cancellation','notifications','version','specialRequestId','requestId','consumedAvailabilitySlots','history','bookingHistory','bookingUndo','undoToken'])assert(!Object.hasOwn(row,key),key);
   }
   assert.equal(data.slots.find(row=>row.id==='one').planningSource,'manual');assert.equal(data.slots.find(row=>row.id==='two').planningSource,'generated');
   assert.deepEqual(data.slots.find(row=>row.id==='actual'),fact());
   assert.deepEqual(f.command(body,{id:'frozen-retry',revision:before.revision}),first,'Same-key receipt replays after parent removal');
   reject(f,body,'metadata-source');
   // New save omits inheritance request; previous same-ID metadata remains with no obsolete command pointer.
   f.command({openSlots:data.slots.filter(row=>!row.booked).map(plain)});
   data=f.store.readWorkspace().data;assert.deepEqual(data.slots.find(row=>row.id==='one').unknown,{preserve:true});assert(!Object.hasOwn(data.slots.find(row=>row.id==='one'),'metadataSourceId'));
   // A later split can reference CURRENT persisted child, not a removed ancestor.
   f.command({openSlots:[fragment('sub',{start:'09:00',end:'09:15',metadataSourceId:'one'}),{...plain(data.slots.find(row=>row.id==='two'))}]});
   const sub=f.store.readWorkspace().data.slots.find(row=>row.id==='sub');assert.deepEqual(sub.unknown,{preserve:true});assert(!Object.hasOwn(sub,'metadataSourceId'));
   reject(f,{openSlots:[{...plain(sub),unknown:{preserve:'unsubmitted'}}]},'invalid-field');
   const booked=f.command({slotId:'two',lessonId:'l30'},{actor:'s1',type:'book'});
   const actual=f.store.readWorkspace().data.slots.find(row=>row.id===booked.result.bookingId);assert.equal(actual.lessonPrice,60);assert.equal(actual.studentUserId,'s1');assert.equal(actual.student.email,'one@test.local');assert(!JSON.stringify(actual.student).includes('SOURCE-CONTACT'));
   assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id==='actual'),fact());
  }finally{f.store.close();}
 }
 // Explicit self-reference still cannot reintroduce prior booking facts via
 // the existing destination merge. Omitted-field legacy behavior stays intact.
 {
  const f=fixture();try {f.command({openSlots:[fragment('broad-source')]});const row=f.store.readWorkspace().data.slots.find(row=>row.id==='broad-source');assert.deepEqual(row.unknown,{preserve:true});assert(!Object.hasOwn(row,'student'));assert(!Object.hasOwn(row,'status'));assert(!Object.hasOwn(row,'bookedAt'));}finally{f.store.close();}
 }
 // No inference: new ID without explicit lineage has no inherited unknown fields.
 {
  const f=fixture();try {const row=fragment();delete row.metadataSourceId;f.command({openSlots:[row]});assert(!Object.hasOwn(f.store.readWorkspace().data.slots.find(value=>value.id===row.id),'unknown'));}finally{f.store.close();}
 }
 // Same-ID old unknown and explicit supported target values keep precedence.
 {
  const existing={...open('existing','09:00','09:30'),unknown:{target:true},note:'Target',planningSource:'generated'};
  const f=fixture([parent(),existing]);try {f.command({openSlots:[fragment('existing',{note:'Explicit target note'})]});const row=f.store.readWorkspace().data.slots.find(row=>row.id==='existing');assert.deepEqual(row.unknown,{target:true});assert.equal(row.note,'Explicit target note');assert.equal(row.planningSource,'generated');}finally{f.store.close();}
 }
 for(const value of [undefined,null,false,0,[],{},'', ' ', 'x'.repeat(181)]) {
  const f=fixture();try {reject(f,{openSlots:[fragment('invalid',{metadataSourceId:value})]},'invalid');}finally{f.store.close();}
 }
 for(const variant of ['missing','foreign','booked','cancelled','started','past','date','location','wider-start','wider-end','invalid-parent']) {
  let row=parent(),target=fragment();let at=now;
  if(variant==='missing')target.metadataSourceId='missing';
  if(variant==='foreign')row.coachId='coach2';
  if(variant==='booked')row.booked=true;
  if(variant==='cancelled')row.status='Cancelled';
  if(variant==='started')at=new Date(date+'T16:01:00Z'); // source09:00 already underway, target10:00 future
  if(variant==='started'){target.start='10:00';target.end='10:30';}
  if(variant==='past'){row.date='2034-12-31';}
  if(variant==='date')target.date='2035-01-09';
  if(variant==='location')target.location='B';
  if(variant==='wider-start')target.start='08:59';
  if(variant==='wider-end'){target.start='11:45';target.end='12:01';}
  if(variant==='invalid-parent')row.start='00:xx';
  const f=fixture([row,fact()]);try {reject(f,{openSlots:[target]},'metadata-source',{at});}finally{f.store.close();}
 }
 {
  const f=fixture();try {
   reject(f,{openSlots:[fragment('made'),fragment('chain',{metadataSourceId:'made'})]});
   reject(f,{openSlots:[fragment()]},'forbidden',{actor:'s1'});
   reject(f,{coachId:'coach2',openSlots:[fragment()]},'forbidden');
   reject(f,{openSlots:[fragment('bad',{lessonPrice:1})]},'invalid-field');
  }finally{f.store.close();}
 }
 // Exact minutes/24:00 and actual HTTP-handler dispatch with SQLite, no socket.
 {
  const f=fixture([{...parent(),start:'23:00',end:'24:00'}]);try {
   let status,body;const id='api';const input=fragment('late',{start:'23:40',end:'24:00'});
   await createProductApi()({req:{method:'POST',headers:{'idempotency-key':id},productBody:{id,expectedRevision:1,type:'publish-availability',payload:{openSlots:[input]}}},res:{writeHead(value){status=value;},end(value){body=JSON.parse(value);}},url:new URL('https://test.local/api/commands'),user:f.store.findUserById('c1'),store:f.store,now});
   assert.equal(status,200);assert(body.ok);assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id==='late').unknown,{preserve:true});
  }finally{f.store.close();}
 }
}finally{await rm(directory,{recursive:true,force:true});}
console.log('Supply metadata PASS actual SQLite/API: explicit bounded original-parent inheritance, known booking facts excluded, same-ID precedence, frozen retry/repeat/new split, malicious metadata/type/owner/time/range/chain failures atomic; saved lesson price, real student ownership and original appointment preserved.');
