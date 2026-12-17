import { confirmHistoryDate } from './navigation-support/history-date.mjs';
import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, now, waitFor } from './fixtures/student-experience.mjs';

// These proposals match an open offer, so the direct-booking prompt appears;
// the flow under test deliberately keeps the special request.
const send = page => {
  page.$('#studentRequestForm').dispatchEvent(new page.w.Event('submit', { bubbles: true, cancelable: true }));
  if (page.$('#studentDirectBookingDialog').open) page.$('#studentDirectBookingContinue').click();
};
function proposal(page, {start='12:00',end='12:30',location='A'}={}) {
  const {$,w}=page;
  if (!$('#studentRequestCoach').value) {
    assert($('#studentRequestCoach').required && $('#studentRequestCoach').validity.valueMissing);
    $('#studentRequestCoach').value='coach1'; $('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));
  }
  $('#studentRequestDate').value=date; $('#studentRequestStart').value=start; $('#studentRequestEnd').value=end;
  $('#studentRequestLocation').value=location; $('#studentRequestMessage').value='Please arrange <private goal>';
}
const facts = fixture => JSON.stringify(fixture.store.readWorkspace().data.slots);
const request = (fixture,id) => fixture.store.readWorkspace().data.bookingRequests.find(r=>r.id===id);
async function settled(page) { await waitFor(()=>!page.api.studentCommands.read().busy,'request settles'); }

// Real single-target entry starts from the booking tab; pending never reserves.
{
 const fixture=setup(), page=await freshStudentExperience({fixture,outcomes:['hold']});
 try {
  const {$,doc,w,posts,api}=page, before=facts(fixture);
  assert.equal($('#studentRequestEntry').hidden,false);
  assert($('#studentRequestEntry').closest('[data-student-content="studentBookPanel"]').classList.contains('active'));
  $('#studentRequestEntry [data-action="new-student-request"]').click();
  assert.equal($('#studentRequestTitle').textContent,'申请特殊约课');
  $('#studentRequestCoach').value='coach2'; $('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));
  proposal(page); send(page); send(page);
  assert.equal(posts.length,1); assert($('#studentRequestDialog').open); assert($('#studentRequestDialog').textContent.includes('正在提交'));
  assert.equal(facts(fixture),before);
  page.release(); await settled(page);
  assert.equal($('#studentRequestDialog').open,false);
  assert($('#studentBookPanel').classList.contains('active')); assert.equal($('#studentSpecialRequests').tagName,'SECTION');
  let row=fixture.store.readWorkspace().data.bookingRequests.at(-1);
  assert.equal(row.type,'special-booking'); assert.equal(row.coachId,'coach2'); assert.equal(row.studentUserId,'s1');
  assert.equal(row.waitingFor,'coach'); assert.equal(facts(fixture),before);
  assert($('#studentRequestDetailTitle').textContent.includes('特殊约课')); assert($('[data-student-request-result]').textContent.includes('等待教练'));
  assert(fixture.service.bootstrap(fixture.store.findUserById('c2'),now).data.bookingRequests.some(r=>r.id===row.id));
  assert(!fixture.service.bootstrap(fixture.store.findUserById('c1'),now).data.bookingRequests.some(r=>r.id===row.id));
  fixture.command('c2','end-request',{requestId:row.id}); await api.studentCommands.refresh();
  assert($('.student-request-status').textContent.includes('教练已拒绝')); assert.equal(facts(fixture),before);
  assert.equal(doc.querySelector('[data-action="student-request-accept"]'),null);
  $('[data-student-panel="studentBookPanel"]').click();
  $('#studentRequestEntry [data-action="student-request-results"]').click(); assert.equal($('#studentSpecialRequests').tagName,'SECTION');
  $('[data-student-panel="studentBookPanel"]').click();
  $('#studentRequestEntry [data-action="new-student-request"]').click(); proposal(page); send(page); await settled(page);
  row=fixture.store.readWorkspace().data.bookingRequests.at(-1);
  fixture.command('c1','accept-request',{requestId:row.id,proposalVersion:1}); await api.studentCommands.refresh();
  assert.equal(request(fixture,row.id).status,'agreed');
  const booked=fixture.store.readWorkspace().data.slots.find(s=>s.specialRequestId===row.id);
  assert(booked?.booked); assert.equal(booked.studentUserId,'s1');
  assert($('[data-student-request-result]').textContent.includes('约课已达成')); assert($('#studentRequestDetail').textContent.includes('当前预约：'));
 } finally {page.close();}
}

// The actual calendar booking detail opens a bound adjustment request, not a new booking.
{
 const fixture=setup(); const bookingId=fixture.command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
 const original=JSON.stringify(fixture.store.readWorkspace().data.slots.find(s=>s.id===bookingId));
 const page=await freshStudentExperience({fixture});
 try {
  const {$,api,w,doc,posts}=page;
  $('[data-student-panel="studentBookingsPanel"]').click();
  confirmHistoryDate(doc, date);
  $('[data-history-view="calendar"]').click();
  $(`[data-history-details="${bookingId}"]`).click();
  const detail=$('#studentHistoryDetailsDialog');assert(detail.open);
  const action=$('#studentHistoryDetailsBody [data-action="student-negotiate"]');assert.equal(action.textContent,'申请调整');action.click();
  assert(!detail.open);assert($('#studentRequestDialog').open);assert.equal($('#studentRequestTitle').textContent,'申请调整预约');
  assert.equal($('#studentRequestBookingId').value,bookingId);assert($('#studentRequestCoach').disabled);
  proposal(page,{start:'11:00',end:'11:30',location:'B'});send(page);await settled(page);
  let row=fixture.store.readWorkspace().data.bookingRequests.at(-1);
  assert.equal(row.type,'booking-change');assert.equal(row.bookingId,bookingId);
  assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots.find(s=>s.id===bookingId)),original);
  fixture.command('c1','end-request',{requestId:row.id});await api.studentCommands.refresh();
  assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots.find(s=>s.id===bookingId)),original);
  assert($('[data-student-request-result]').textContent.includes('未因此变更预约'));
  // Existing record action uses the same binding after the declined attempt.
  $(`[data-history-details="${bookingId}"]`).click();$('#studentHistoryDetailsBody [data-action="student-negotiate"]').click();
  proposal(page,{start:'11:00',end:'11:30',location:'B'});send(page);await settled(page);
  row=fixture.store.readWorkspace().data.bookingRequests.at(-1);
  fixture.command('c1','propose-request',{requestId:row.id,proposal:{price:71}});await api.studentCommands.refresh();
  $('[data-action="student-request-propose"]').click();assert($('#studentRequestMessage').disabled);assert($('#studentRequestMessage').closest('label').hidden);
  $('#studentRequestPrice').value='72';send(page);await settled(page);assert.equal(request(fixture,row.id).proposal.version,3);
  fixture.command('c1','propose-request',{requestId:row.id,proposal:{price:73}});await api.studentCommands.refresh();
  assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots.find(s=>s.id===bookingId)),original);
  const count=posts.length;$('[data-action="student-request-accept"]').click();$('[data-action="student-request-accept"]').click();await settled(page);
  assert.equal(posts.length,count+1,'accept is serialized and double processing is blocked');
  const changed=fixture.store.readWorkspace().data.slots.find(s=>s.id===bookingId);
  assert.equal(changed.start,'11:00');assert.equal(changed.location,'B');assert.equal(changed.lessonPrice,73);
  assert.equal(changed.studentUserId,'s1');assert.equal(request(fixture,row.id).status,'agreed');
  assert($('[data-student-request-result]').textContent.includes('调整已达成'));
  assert.equal(doc.querySelector('[data-action="student-request-accept"]'),null);
 } finally {page.close();}
}
console.log('Seven student requests flow PASS: booking-tab special request, correct coach visibility/pending/decline/agreement, real booking-detail adjustment, original protection, propose/current-version accept and duplicate guard. Real domain + injected transport; not HTTP/browser.');
