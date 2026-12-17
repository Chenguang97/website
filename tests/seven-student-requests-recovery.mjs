import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, waitFor } from './fixtures/student-experience.mjs';

function fill(page) {
 const {$,w}=page;
 $('#studentRequestEntry [data-action="new-student-request"]').click();
 assert($('#studentRequestCoach').required && $('#studentRequestCoach').validity.valueMissing);
 $('#studentRequestCoach').value='coach1'; $('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));
 $('#studentRequestDate').value=date; $('#studentRequestStart').value='12:00';$('#studentRequestEnd').value='12:30';
 $('#studentRequestPrice').value='78.25';$('#studentRequestMessage').value='Keep my request details';
}
function fields(page) {return JSON.stringify([...page.$('#studentRequestForm').elements].filter(e=>e.matches('input,select,textarea')).map(e=>[e.id,e.value,e.disabled]));}
const requests = page => page.store.readWorkspace().data.bookingRequests;
for (const outcome of ['409','lost','hold']) {
 const page=await freshStudentExperience({outcomes:[outcome]});
 try {
  const {$,posts,api,w,store,doc}=page;const before=JSON.stringify(store.readWorkspace().data.slots);
  fill(page);const baseline=fields(page);
  // Closing and an invalid form are pure UI actions, never dummy business operations.
  $('#studentRequestDialog [data-student-close]').click();assert.equal(posts.length,0);
  fill(page);$('#studentRequestStart').value='';page.submit();assert.equal(posts.length,0);
  $('#studentRequestStart').value='12:00';page.submit();page.submit();assert.equal(posts.length,1);
  assert($('#studentRequestDialog').open);assert($('#studentRequestForm button[type="submit"]').disabled);
  if(outcome==='hold') {
   $('#studentRequestMessage').value='New edits while waiting';page.release();
   await waitFor(()=>!api.studentCommands.read().busy,'Held submission settles');
   assert($('#studentRequestDialog').open,'Confirmed old snapshot does not discard newer native edits');
   assert.equal($('#studentRequestMessage').value,'New edits while waiting');assert.equal(requests(page).length,1);
  } else {
   await waitFor(()=>!api.studentCommands.read().busy,'Failure settles');
   assert($('#studentRequestDialog').open);assert.equal(fields(page),baseline);
   const unresolved=fields(page);$('#studentRequestEntry [data-action="new-student-request"]').click();assert.equal(fields(page),unresolved);
   assert.equal(posts.length,1,'Recovery lock cannot create another command');
   if(outcome==='409') {
    assert.equal(requests(page).length,0);assert($('#studentRequestDialog').textContent.includes('草稿已保留'));
    $('#studentRequestDialog [data-student-service="refresh"]').click();await waitFor(()=>!api.studentCommands.read().blocked,'Refresh definite rejection');
    assert.equal(fields(page),baseline);page.submit();await waitFor(()=>!api.studentCommands.read().busy,'Resubmission settles');
   } else {
    assert.equal(requests(page).length,1);assert($('#studentRequestDialog').textContent.includes('不确定'));
    const command=JSON.stringify(posts[0]);$('#studentRequestDialog [data-student-service="retry"]').click();await waitFor(()=>!api.studentCommands.read().busy,'Original request replay settles');
    assert.equal(JSON.stringify(posts[1]),command,'Retry preserves exact command and idempotency key');
   }
   assert(!$('#studentRequestDialog').open);assert($('#studentRequestsPanel').classList.contains('active'),'Submitted request is shown in the requests tab');
   assert.equal($('#studentSpecialRequests').tagName,'SECTION');assert($('[data-student-request-result]').textContent.includes('等待教练'));
   assert.equal(requests(page).length,1);assert.equal(posts.length,2);
  }
  assert.equal(JSON.stringify(store.readWorkspace().data.slots),before,'Neither pending nor recovery reserves or moves slots');
 } finally {page.close();}
}
// Backend remains the authority for non-owner/non-target access and atomic acceptance conflicts.
{
 const fixture=setup();const proposal={date,start:'09:00',end:'09:30',lessonId:'l30',location:'A',price:60};
 const id=fixture.command('s1','create-request',{coachId:'coach1',proposal}).result.requestId;
 for(const [actor,type,payload] of [['s2','end-request',{requestId:id}],['c2','accept-request',{requestId:id,proposalVersion:1}],['s2','create-request',{coachId:'coach1',bookingId:'no-such-booking',proposal}]]) {
  assert.throws(()=>fixture.command(actor,type,payload),e=>['forbidden','not-found'].includes(e.code));
 }
 fixture.command('s2','book',{slotId:'open1',lessonId:'l30'});const before=JSON.stringify(fixture.store.readWorkspace());
 assert.throws(()=>fixture.command('c1','accept-request',{requestId:id,proposalVersion:1}),e=>e.status===409);
 assert.equal(JSON.stringify(fixture.store.readWorkspace()),before,'Conflict acceptance rolls back request and bookings together');
}
console.log('Seven student requests recovery PASS: cancel/validation no POST, pending double guard, newer native edits, definite failure retained + refresh, unknown commit original command/key replay, one actual request/no holds, ownership and conflict rollback. In-process domain transport.');
