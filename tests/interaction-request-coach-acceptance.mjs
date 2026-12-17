import assert from 'node:assert/strict';
import { page, tick } from './coach-editor-support/page.mjs';
import { date, now } from './product-domain-support/fixture.mjs';
const proposal={date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:77.35};
async function settle(p) {for(let i=0;i<100;i++){if(!p.api.service.inspectTestJournal().some(x=>x.running))return;await tick();}assert.fail('Operation pending');}
for(const adjustment of [false,true]) {
 let requestId,bookingId;
 const p=await page({configure(b){
  if(adjustment) bookingId=b.command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
  requestId=b.command('s1','create-request',{coachId:'coach1',...(bookingId?{bookingId}:{}),proposal}).result.requestId;
 }});
 try {
  const $=id=>p.d.getElementById(id), data=()=>p.backend.store.readWorkspace().data;
  $('coachPendingTrigger').click();p.d.querySelector(`[data-request-id="${requestId}"]`).click();
  const original=JSON.stringify(data().slots);
  $('coachRequestReply').value='确认问题后仍可接受学生原提案';$('sendCoachRequestReply').click();await settle(p);
  const request=data().bookingRequests.find(r=>r.id===requestId);
  assert.equal(request.waitingFor,'student');assert.equal(request.proposerRole,'student');assert.equal(request.proposal.version,1);
  assert.equal($('acceptCoachRequest').hidden,false,'Chat turn does not revoke original proposal eligibility');
  assert.equal(JSON.stringify(data().slots),original);
  const release=p.hold();$('acceptCoachRequest').click();
  $('acceptCoachRequest').click();assert.equal(p.commands.filter(c=>c.type==='accept-request').length,1);
  release();await settle(p);
  const accepted=data().bookingRequests.find(r=>r.id===requestId);
  assert.equal(accepted.status,'agreed');assert.equal($('coachRequestId').value,requestId);
  assert.equal($('coachRequestHistory').open,true);assert($('coachRequestHistoryRecords').querySelector(`[data-request-id="${requestId}"]`).classList.contains('is-selected'));assert.equal($('coachRequestStatus').textContent,'已达成');
  assert($('coachRequestSummary').textContent.includes(adjustment?'调整已生效':'已形成预约'));
  const bookings=data().slots.filter(r=>adjustment?r.id===bookingId:r.specialRequestId===requestId);
  assert.equal(bookings.length,1);assert.equal(bookings[0].start,'12:00');assert.equal(bookings[0].lessonPrice,77.35);
  const student=p.backend.service.bootstrap(p.backend.store.findUserById('s1'),now).data.bookingRequests.find(r=>r.id===requestId);
  assert.equal(student.status,'agreed');
  await p.api.service.refreshCoachService();assert.equal($('coachRequestId').value,requestId);assert.equal($('coachRequestStatus').textContent,'已达成');
  assert.deepEqual(p.errors,[]);
 } finally {p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
// A coach's counterproposal stays unavailable even after messages return the
// conversation turn to the coach; stale version and conflicts remain server-owned.
{
 let requestId;
 const p=await page({configure(b){requestId=b.command('s1','create-request',{coachId:'coach1',proposal}).result.requestId;b.command('c1','propose-request',{requestId,proposal});b.command('s1','message-request',{requestId,message:'学生询问细节，不是接受'});}});
 try {
  const $=id=>p.d.getElementById(id);$('coachPendingTrigger').click();p.d.querySelector(`[data-request-id="${requestId}"]`).click();
  assert.equal($('acceptCoachRequest').hidden,true);
  const before=JSON.stringify(p.backend.store.readWorkspace().data);$('acceptCoachRequest').click();await settle(p);
  assert.equal(p.commands.length,0);assert.equal(JSON.stringify(p.backend.store.readWorkspace().data),before);
 }finally{p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
// Lost acknowledgement must retry the original immutable command, never duplicate
// the message or lose the active conversation after its eventual acknowledgement.
{
 let requestId;
 const p=await page({configure(b){requestId=b.command('s1','create-request',{coachId:'coach1',proposal}).result.requestId;}});
 try {
  const $=id=>p.d.getElementById(id);$('coachPendingTrigger').click();p.d.querySelector(`[data-request-id="${requestId}"]`).click();
  $('coachRequestReply').value='uncertain unique reply';p.lose();$('sendCoachRequestReply').click();await settle(p);
  const originalCommand=JSON.stringify(p.commands[0]);assert.equal($('coachRequestReply').value,'uncertain unique reply');
  $('sendCoachRequestReply').click();await settle(p);assert.equal(p.commands.length,1);
  $('coachServiceRetry').click();await settle(p);assert.equal(JSON.stringify(p.commands[1]),originalCommand);
  const events=p.backend.store.readWorkspace().data.bookingRequests.find(r=>r.id===requestId).events;
  assert.equal(events.filter(e=>e.message==='uncertain unique reply').length,1);
  assert.equal($('coachRequestId').value,requestId);assert.equal($('coachRequestReply').value,'');assert.equal($('acceptCoachRequest').hidden,false);
 }finally{p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
// Completing an operation may reveal its result only while it remains selected.
{
 let first,second;
 const p=await page({configure(b){first=b.command('s1','create-request',{coachId:'coach1',proposal}).result.requestId;second=b.command('s2','create-request',{coachId:'coach1',proposal:{...proposal,start:'14:00',end:'14:30'}}).result.requestId;}});
 try {
  const $=id=>p.d.getElementById(id);$('coachPendingTrigger').click();p.d.querySelector(`[data-request-id="${first}"]`).click();
  $('coachRequestReply').value='first pending reply';const release=p.hold();$('sendCoachRequestReply').click();
  p.d.querySelector(`[data-request-id="${second}"]`).click();$('coachRequestReply').value='second unsent raw draft';
  release();await settle(p);
  assert.equal($('coachRequestId').value,second);assert.equal($('coachRequestReply').value,'second unsent raw draft');
  assert(!p.d.getElementById('coachRequestConversation').textContent.includes('first pending reply'));
  assert(p.backend.store.readWorkspace().data.bookingRequests.find(r=>r.id===first).events.some(e=>e.message==='first pending reply'));
 }finally{p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
console.log('Interaction coach acceptance PASS: both types after ordinary reply, one actual accepted booking, durable student result, history/refresh continuity, own proposal blocked, double accept blocked and unknown-message exact-key recovery. Real in-process service, not HTTP/browser.');
