import assert from 'node:assert/strict';
import { page, tick } from './coach-editor-support/page.mjs';
import { answerConfirmDialog } from './fixtures/confirm-dialog.mjs';
import { date, now } from './product-domain-support/fixture.mjs';
const proposal={date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:77.35};
const plain=value=>JSON.parse(JSON.stringify(value));
async function settle(p) {
 for(let i=0;i<100;i++) { if(!p.api.service.inspectTestJournal().some(item=>item.running)) return; await tick(); }
 assert.fail('Coach operation did not settle');
}
for(const adjustment of [false,true]) {
 let requestId, bookingId;
 const p=await page({configure(b){
  if(adjustment) bookingId=b.command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
  requestId=b.command('s1','create-request',{coachId:'coach1',...(bookingId?{bookingId}:{}),proposal,message:'学生希望这个时间'}).result.requestId;
 }});
 try {
  const $=id=>p.d.getElementById(id), facts=()=>JSON.stringify(p.backend.store.readWorkspace().data.slots);
  const original=facts();
  $('coachPendingTrigger').click();
  p.d.querySelector(`[data-request-id="${requestId}"]`).click();
  assert.equal($('coachRequestId').value,requestId);
  assert.equal($('coachRequestType').textContent,adjustment?'预约调整':'特殊约课');
  assert.equal($('coachRequestWorkspace').hidden,false);
  assert.equal(p.w.getComputedStyle(p.d.querySelector('[data-coach-request-mode-note]')).display,'none','Authenticated service must not pretend to be browser-local demo');
  // Ordinary reply moves conversation turn, but preserves this thread and its
  // untouched proposal draft rather than choosing a fallback from pending.
  $('openCoachRequestProposal').click();
  $('coachRequestLocation').value='raw unfinished proposal';
  $('coachRequestReply').value='教练第一条回复 <img src=x>';
  $('sendCoachRequestReply').click(); await settle(p);
  assert.equal($('coachRequestId').value,requestId);
  assert.equal($('coachRequestDetailContent').hidden,false);
  assert.equal(p.d.querySelector('[data-request-filter="all"]').getAttribute('aria-pressed'),'true');
  assert.equal($('coachRequestLocation').value,'raw unfinished proposal');
  assert.equal($('coachRequestReply').value,'');
  assert($('coachRequestConversation').textContent.includes('教练第一条回复 <img src=x>'));
  assert.equal($('coachRequestConversation').querySelector('img'),null);
  assert($('coachRequestMessage').textContent.includes('回复已保存'));
  assert.equal(facts(),original,'Chat cannot reserve or move any slot');
  $('coachRequestReply').value='教练连续第二条回复'; $('sendCoachRequestReply').click(); await settle(p);
  assert.equal($('coachRequestId').value,requestId);
  assert($('coachRequestConversation').textContent.includes('教练连续第二条回复'));
  p.backend.command('s1','message-request',{requestId,message:'学生回复确认细节'});
  await p.api.service.refreshCoachService();
  assert($('coachRequestConversation').textContent.includes('学生回复确认细节'));
  assert.equal(facts(),original);
  const student=p.backend.service.bootstrap(p.backend.store.findUserById('s1'),now).data.bookingRequests.find(row=>row.id===requestId);
  assert(student.events.some(event=>event.message==='教练连续第二条回复'),'Student bootstrap receives durable coach message');
  // Rejected operation keeps the exact input and this request visible.
  $('coachRequestReply').value='失败时应保留输入'; p.reject();
  $('sendCoachRequestReply').click(); await settle(p);
  assert.equal($('coachRequestReply').value,'失败时应保留输入');
  assert.equal($('coachRequestId').value,requestId);
  assert(!p.backend.store.readWorkspace().data.bookingRequests.find(r=>r.id===requestId).events.some(e=>e.message==='失败时应保留输入'));
  assert.equal(facts(),original);
  // End uses existing service and exposes same request/result in history.
  $('endCoachRequest').click(); await tick(); answerConfirmDialog(p.dom.window.document, 'cancel'); await tick(); await settle(p);
  assert.equal($('coachRequestStatus').hidden,true,'继续商议 keeps the request open');
  $('endCoachRequest').click(); await tick(); answerConfirmDialog(p.dom.window.document); await tick(); await settle(p);
  assert.equal($('coachRequestId').value,requestId);
  assert.equal($('coachRequestStatus').textContent,'已拒绝');
  assert.equal($('coachRequestHistory').open,true);
  assert.equal($('coachRequestReply').disabled,true);
  assert.equal($('acceptCoachRequest').hidden,true);
  const result=p.backend.service.bootstrap(p.backend.store.findUserById('s1'),now).data.bookingRequests.find(row=>row.id===requestId);
  assert.equal(result.status,'ended'); assert.equal(result.endedBy.role,'coach');
  assert.equal(facts(),original,'Refusal preserves original booking and creates no booking');
  const commands=p.commands.length; $('endCoachRequest').click(); $('acceptCoachRequest').click(); await settle(p);
  assert.equal(p.commands.length,commands,'Terminal actions cannot duplicate processing');
  assert.deepEqual(p.errors,[]);
 } finally {p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
console.log('Interaction request coach conversation PASS: both real service request types, pending -> continuous messages -> student projection -> rejection/history; preserved raw draft and rejected-input, no slot changes, no repeated terminal processing. Injected in-process transport, not HTTP/browser E2E.');
