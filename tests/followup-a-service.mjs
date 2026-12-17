import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, waitFor } from './fixtures/student-experience.mjs';
const fixture=setup(),page=await freshStudentExperience({fixture,outcomes:['hold']});
try {
 const {$,api,w,doc,posts}=page, before=JSON.stringify(fixture.store.readWorkspace().data.slots);
 const title=$('#studentRequestEntry').parentElement;assert.equal(title.querySelector('h3').textContent,'预约课程');assert(title.querySelector('button svg'));
 const start=()=>$('#studentRequestEntry [data-action="new-student-request"]').click();
 start();assert.equal($('#studentRequestCoach').disabled,false);
 assert.equal($('#studentRequestCoach').value,'');assert.equal($('#studentRequestCoach').options[0].textContent,'请选择教练');assert($('#studentRequestCoach').required);assert($('#studentRequestCoach').validity.valueMissing);
 assert.equal([...$('#studentRequestCoach').options].filter(option=>option.value).length,2,'All actual coaches remain selectable without a filter');
 $('#studentRequestForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(posts.length,0,'An empty target cannot submit a real command');
 $('#studentRequestCoach').value='coach2';$('[data-student-close="studentRequestDialog"]').click();assert.equal(posts.length,0);
 api.selectStudentCoach('coach1');api.applyStudentFilters();start();assert.equal($('#studentRequestCoach').value,'coach1');assert.equal($('#studentRequestCoach').disabled,false);
 $('#studentRequestCoach').value='coach2';$('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));
 $('#studentRequestDate').value=date;$('#studentRequestStart').value='13:00';$('#studentRequestEnd').value='13:30';$('#studentRequestPrice').value='74';$('#studentRequestMessage').value='Shared form, actual service target';
 const submit=()=>$('#studentRequestForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));submit();submit();assert.equal(posts.length,1);
 assert.equal(posts[0].command.payload.coachId,'coach2');assert.equal(fixture.store.readWorkspace().data.bookingRequests.length,0);
 page.release();await waitFor(()=>!api.studentCommands.read().busy,'request settles');
 const row=fixture.store.readWorkspace().data.bookingRequests[0];assert.equal(row.coachId,'coach2');assert.equal(row.studentUserId,'s1');assert(!row.demoStudentScenario);
 assert.equal(doc.querySelectorAll('[data-student-request-select]').length,1,'Service must not receive seeded Demo rows');assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots),before);
 assert.equal(doc.querySelector('[data-student-panel="studentRequestsPanel"]').firstChild.textContent,'我的请求');
 fixture.command('c2','message-request',{requestId:row.id,message:'Actual target coach reply'});await api.studentCommands.refresh();assert($('.student-request-events').textContent.includes('Actual target coach reply'));
 // Existing request and multi-target dialogs remain bound; waitlist retains its original default.
 $('[data-action="student-request-propose"]').click();assert.equal($('#studentRequestCoach').value,'coach2');assert($('#studentRequestCoach').disabled);assert(![...$('#studentRequestCoach').options].some(option=>option.value===''));
 $('[data-student-close="studentRequestDialog"]').click();
 $('[data-action="subscribe-opening"]').click();assert($('#studentWaitlistDialog').open);assert.equal($('#studentWaitlistCoach').value,'coach1');assert(![...$('#studentWaitlistCoach').options].some(option=>option.value===''));$('[data-student-close="studentWaitlistDialog"]').click();
 for(const option of $('#multiCoachRequestTargets').options)option.selected=true;
 $('[data-action="send-multi-coach-request"]').click();assert($('#studentRequestCoach').disabled);assert.equal($('#studentRequestCoach').value,'coach1');assert(![...$('#studentRequestCoach').options].some(option=>option.value===''));assert.equal(doc.querySelectorAll('[data-batch-coach]').length,2);
 $('[data-student-close="studentRequestDialog"]').click();assert.equal(posts.length,1,'Opening protected existing paths sends no new command');
 fixture.command('c2','end-request',{requestId:row.id});await api.studentCommands.refresh();assert($('[data-student-request-result]').textContent.includes('教练已拒绝'));assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots),before);
 assert(!fixture.service.bootstrap(fixture.store.findUserById('c1'),new Date('2035-01-01T15:00:00Z')).data.bookingRequests.some(r=>r.id===row.id));
 assert.equal(Object.keys(w.localStorage).filter(key=>key.includes('slots')).length,0,'True service does not initialize local Demo request envelope');
}finally{page.close();}
console.log('Followup A service PASS: title action/no filter prerequisite, unique coach prefill editable to different target, cancel/no submit, double submit guard, correct actor/coach/replies/refusal/no-holds and no Demo seed leakage. Injected real-domain service, not HTTP/Chrome.');
