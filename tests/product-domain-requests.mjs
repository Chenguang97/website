import assert from 'node:assert/strict';
import { setup, date, now } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
const error=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
const proposal=(extra={})=>({date,start:'11:00',end:'11:45',location:'A',lessonId:'l45',...extra});
{
  const {command,store,service}=setup();
  const bookingId=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
  const before=store.readWorkspace().data.slots.find(row=>row.id===bookingId);
  const requestId=command('s1','create-request',{coachId:'coach1',bookingId,proposal:proposal(),message:'Please change'}).result.requestId;
  assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===bookingId),before,'No hold or change before agreement');
  error(()=>command('s2','message-request',{requestId,message:'spoof'}),'forbidden');
  command('c1','message-request',{requestId,message:'Offer a new price'});
  command('c1','propose-request',{requestId,proposal:proposal({price:77.25})});
  let thread=store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId);
  assert.equal(thread.proposal.version,2);assert.equal(thread.proposal.price,77.25);assert.deepEqual(thread.acceptedBy,['coach']);
  error(()=>command('s1','accept-request',{requestId,proposalVersion:1}),'proposal-version');
  error(()=>command('c1','accept-request',{requestId,proposalVersion:2}),'request-not-actionable');
  command('s1','accept-request',{requestId,proposalVersion:2});
  const changed=store.readWorkspace().data.slots.find(row=>row.id===bookingId);
  assert.equal(changed.start,'11:00');assert.equal(changed.lessonPrice,77.25);assert.equal(changed.studentUserId,'s1');assert.equal(changed.id,before.id);
  thread=store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId);assert.equal(thread.status,'agreed');assert.deepEqual(thread.acceptedBy,['coach','student']);
  assert(!JSON.stringify(thread.events).includes('demo'));
  assert(!JSON.stringify(service.bootstrap(store.findUserById('s2'),now)).includes('Offer a new price'));
}
{
  const {command,store}=setup();
  const requestId=command('s1','create-request',{coachId:'coach1',proposal:proposal({price:12.34})}).result.requestId;
  const snapshot=signature(store.inspect());
  error(()=>command('c1','propose-request',{requestId,proposal:proposal({price:-1})}),'proposal-price');
  error(()=>command('c1','propose-request',{requestId,proposal:proposal({price:3.001})}),'proposal-price');
  assert.equal(signature(store.inspect()),snapshot);
  command('c1','accept-request',{requestId,proposalVersion:1});
  assert.equal(store.readWorkspace().data.slots.find(row=>row.specialRequestId===requestId).lessonPrice,12.34);
}
{
  const {command,store}=setup();
  const requestId=command('s1','create-request',{coachId:'coach1',proposal:proposal({start:'09:00',end:'09:30',lessonId:'l30'})}).result.requestId;
  command('s2','book',{slotId:'open1',lessonId:'l30'});
  const snapshot=signature(store.inspect());
  assert.throws(()=>command('c1','accept-request',{requestId,proposalVersion:1}),e=>e.status===409);
  assert.equal(signature(store.inspect()),snapshot,'Atomic acceptance failure keeps negotiation and established appointment');
}
{
  const {command,store,service}=setup();
  const requestId=command('s1','create-request',{coachId:'coach1',proposal:proposal()}).result.requestId;
  const expiry=store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).expiresAt;
  assert.equal(expiry,new Date(now.getTime()+3*86400000).toISOString());
  const later=new Date(expiry);
  error(()=>command('c1','accept-request',{requestId,proposalVersion:1},{now:later}),'request-not-actionable');
  assert.equal(service.bootstrap(store.findUserById('s1'),later).data.bookingRequests[0].status,'expired');
}
{
  const {command,store}=setup();
  const requestId=command('s1','create-request',{coachId:'coach1',proposal:proposal({date:'2035-01-02'})}).result.requestId;
  assert.equal(store.readWorkspace().data.bookingRequests[0].expiresAt,'2035-01-02T18:00:00.000Z');
  command('c1','extend-request',{requestId});
  assert.equal(store.readWorkspace().data.bookingRequests[0].waitingFor,'coach');
  command('c1','end-request',{requestId});error(()=>command('s1','message-request',{requestId,message:'late'}),'request-not-actionable');
}
console.log('Product domain negotiation PASS: joint versioned price offers, original preserved until atomic agreement, conflict rollback, no IDOR, messages/privacy, actual expiry/extension/end.');

{
 const {command,store}=setup();
 const requestId=command('s1','create-request',{coachId:'coach1',proposal:proposal({price:55})}).result.requestId;
 command('c1','propose-request',{requestId,proposal:{date,start:'12:00',end:'12:45',location:'A',price:77.25}});
 const version=store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).proposal;
 assert.equal(version.lessonId,'l45');assert.equal(version.price,77.25);assert.equal(version.version,2);
 command('s1','accept-request',{requestId,proposalVersion:2});
 assert.equal(store.readWorkspace().data.slots.find(row=>row.specialRequestId===requestId).lessonPrice,77.25);
}
console.log('Product real counter-proposal compatibility PASS: coach date/time/location/price form inherits current lesson identity without resetting offer or bypassing versioned acceptance.');
