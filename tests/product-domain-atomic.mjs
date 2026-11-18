import { createDomainService } from '../server/product/domain-service.mjs';
import assert from 'node:assert/strict';
import { setup, date, now, memoryStore, users, profile } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
{
 const {store,command}=setup();
 const write=store.writeWorkspace;
 const before=signature(store.inspect());
 store.writeWorkspace=()=>{throw new Error('simulated durable write failure');};
 assert.throws(()=>command('s1','book',{slotId:'open1',lessonId:'l30'},{id:'retry'}),/durable write failure/);
 assert.equal(signature(store.inspect()),before,'Failed save has no booking/receipt/audit partial commit');
 store.writeWorkspace=write;
 const saved=command('s1','book',{slotId:'open1',lessonId:'l30'},{id:'retry'});
 assert.equal(saved.ok,true);
 const undo=saved.result.undoToken;
 const after=signature(store.inspect());
 store.writeWorkspace=()=>{throw Error('undo save failure');};
 assert.throws(()=>command('s1','undo-booking',{token:undo},{id:'undo-retry'}),/undo save failure/);
 assert.equal(signature(store.inspect()),after,'Failed undo keeps token and latest booking');
 store.writeWorkspace=write;
 command('s1','undo-booking',{token:undo},{id:'undo-retry'});
 assert.equal(store.readWorkspace().data.slots.some(row=>row.booked),false);
}
{
 const {store,command}=setup();
 const bookingId=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
 const cancel=command('s1','cancel-booking',{bookingId});
 const source=store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start==='09:00');
 command('s2','book',{slotId:source.id,lessonId:'l30'});
 const before=signature(store.inspect());
 assert.throws(()=>command('s1','undo-booking',{token:cancel.result.undoToken}),e=>e.status===409);
 assert.equal(signature(store.inspect()),before,'Later valid student booking survives undo conflict');
}
{
 const {store,command}=setup();
 for(let index=0;index<35;index++) {
  const source=store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start==='09:00');
  const booked=command('s1','book',{slotId:source.id,lessonId:'l30'});
  command('s1','cancel-booking',{bookingId:booked.result.bookingId});
 }
 const data=store.readWorkspace().data;
 assert.equal(data.bookingUndo.filter(row=>row.actorId==='s1').length,30);
 assert(data.slots.some(row=>!row.booked&&row.coachId==='coach1'&&row.start==='09:00'),'Original consumed supply independent of history limit');
 assert(data.bookingUndo.every(row=>!Object.hasOwn(row,'data')&&!Object.hasOwn(row,'workspace')));
}
console.log('Product command atomicity PASS: write/undo failure retries preserve state/receipts/tokens, later bookings protected, bounded30 history with independent consumed supply.');

{
 const pending={id:'pending',email:'pending@test.local',name:'Applicant',role:'coach',status:'pending',coachId:'new-coach'};
 const store=memoryStore({},[...users,pending]);const service=createDomainService({store});
 const complete={...profile('Applicant'),id:'new-coach',coachId:'new-coach'};delete complete.privateMemo;
 const command={id:'pending-save-retry',expectedRevision:0,type:'save-profile',payload:{profile:complete}};
 const saved=service.execute(pending,command,now);
 service.execute(users[4],{id:'approve',expectedRevision:1,type:'admin-update-user',payload:{userId:pending.id,changes:{status:'active'}}},now);
 assert.deepEqual(service.execute(pending,command,now),saved,'Approval does not invalidate identical save receipt in unchanged role/ownership');
}
