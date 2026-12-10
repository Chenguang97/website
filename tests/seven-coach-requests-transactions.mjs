import assert from 'node:assert/strict';
import { setup, date, now } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
const offer={date,start:'11:00',end:'11:30',location:'A',lessonId:'l30',price:77.35};
for(const adjustment of [false,true]) for(const outcome of ['accept','reject']) {
 const {command,store,service}=setup();
 const bookingId=adjustment?command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId:undefined;
 const before=signature(store.readWorkspace().data.slots);
 const requestId=command('s1','create-request',{coachId:'coach1',...(bookingId?{bookingId}:{}),proposal:offer,message:'希望调整时间和地点'}).result.requestId;
 assert.equal(signature(store.readWorkspace().data.slots),before);
 const coach=()=>service.bootstrap(store.findUserById('c1'),now).data.bookingRequests.find(r=>r.id===requestId);
 assert.equal(coach().type,adjustment?'booking-change':'special-booking'); assert.equal(coach().waitingFor,'coach');
 assert.throws(()=>command('c2','end-request',{requestId}),e=>e.code==='forbidden');
 assert.throws(()=>command('s2','accept-request',{requestId,proposalVersion:1}),e=>e.code==='forbidden');
 assert.equal(signature(store.readWorkspace().data.slots),before);
 if(outcome==='reject') {
  command('c1','end-request',{requestId});
  assert.equal(signature(store.readWorkspace().data.slots),before,'Reject never moves or creates booking');
  assert.equal(coach().endedBy.role,'coach');
 } else {
  assert.throws(()=>command('c1','accept-request',{requestId,proposalVersion:2}),e=>e.code==='proposal-version');
  const revision=store.readWorkspace().revision;
  const receipt=command('c1','accept-request',{requestId,proposalVersion:1},{id:'unique-accept',revision});
  const committed=signature(store.readWorkspace().data);
  assert.deepEqual(command('c1','accept-request',{requestId,proposalVersion:1},{id:'unique-accept',revision}),receipt,'Original idempotency key replays receipt');
  assert.equal(signature(store.readWorkspace().data),committed);
  const slots=store.readWorkspace().data.slots;
  const applied=slots.filter(r=>adjustment?r.id===bookingId:r.specialRequestId===requestId);
  assert.equal(applied.length,1); assert.equal(applied[0].start,offer.start); assert.equal(applied[0].lessonPrice,offer.price);
 }
 const student=service.bootstrap(store.findUserById('s1'),now).data.bookingRequests.find(r=>r.id===requestId);
 assert.equal(student.status,outcome==='accept'?'agreed':'ended','Student sees same durable outcome');
 assert.throws(()=>command('c1','accept-request',{requestId,proposalVersion:1}),e=>e.code==='request-not-actionable');
 assert.throws(()=>command('c1','end-request',{requestId}),e=>e.code==='request-not-actionable');
}
console.log('Seven coach requests transactions PASS: both request types visible to target coach, waiting/reject preserve original, real atomic accept, student result, foreign actors denied, stale versions and repeated processing denied, same-key accept replay. In-process real service, not HTTP.');
