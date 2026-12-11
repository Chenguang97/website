import assert from 'node:assert/strict';
import { freshStudentExperience, setup, date, waitFor } from './fixtures/student-experience.mjs';
const fixture=setup();
const id=fixture.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:60},message:'Initial request'}).result.requestId;
fixture.command('c1','propose-request',{requestId:id,proposal:{price:73}});
const page=await freshStudentExperience({fixture});
try {
 const {$,api,w,posts,doc}=page;
 assert.equal($('#studentRequestAccess').hidden,true);
 assert.equal($('#studentSpecialRequests').tagName,'SECTION');assert(!$('#studentSpecialRequests').closest('details'));
 assert(!$('#studentRequestEntry [data-action="new-student-request"]').hidden);
 const before=JSON.stringify(fixture.store.readWorkspace().data.slots);
 const version=fixture.store.readWorkspace().data.bookingRequests[0].proposal.version;
 const accept=()=> $('[data-action="student-request-accept"]');
 assert(!accept().disabled);
 const send=async text=>{
  const form=$('form[data-student-request-message]');form.elements.message.value=text;
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await waitFor(()=>!api.studentCommands.read().busy,'Reply settles');
 };
 await send('Student ordinary reply <img src=x>');
 let row=fixture.store.readWorkspace().data.bookingRequests[0];
 assert.equal(row.waitingFor,'coach');assert.equal(row.proposal.version,version);assert.equal(row.proposal.price,73);
 assert(!accept().disabled,'Student own chat reply must not revoke eligibility for the unchanged coach proposal');
 assert.equal(doc.querySelector('.student-request-events img'),null);
 fixture.command('c1','message-request',{requestId:id,message:'Coach ordinary reply, same proposal'});
 await api.studentCommands.refresh();
 assert($('.student-request-events').textContent.includes('Coach ordinary reply, same proposal'));
 assert(!accept().disabled);assert.equal(fixture.store.readWorkspace().data.bookingRequests[0].proposal.version,version);
 await send('Student second reply');assert(!accept().disabled);
 assert.equal(JSON.stringify(fixture.store.readWorkspace().data.slots),before,'Messages do not occupy or move reservations');
 // New replies remain durable in the actual projection after reload/re-entry.
 const reloaded=await freshStudentExperience({fixture});
 try {assert(reloaded.$('.student-request-events').textContent.includes('Student second reply'));assert(!reloaded.$('[data-action="student-request-accept"]').disabled);}finally{reloaded.close();}
 // Clear unsubmitted reply then accept exact unchanged current proposal.
 const count=posts.length;accept().click();await waitFor(()=>!api.studentCommands.read().busy,'Acceptance settles');
 assert.equal(posts.length,count+1);assert.equal(posts.at(-1).command.payload.proposalVersion,version);
 row=fixture.store.readWorkspace().data.bookingRequests[0];assert.equal(row.status,'agreed');
 assert(fixture.store.readWorkspace().data.slots.find(s=>s.specialRequestId===id)?.booked);
 assert($('[data-student-request-result]').textContent.includes('约课已达成'));assert.equal(doc.querySelector('[data-action="student-request-accept"]'),null);
}finally{page.close();}
// Proposer remains ineligible even after receiving or sending ordinary messages.
const own=setup();const ownId=own.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'13:00',end:'13:30',location:'A',lessonId:'l30',price:60}}).result.requestId;
own.command('c1','message-request',{requestId:ownId,message:'Discussing without proposing'});
const ownPage=await freshStudentExperience({fixture:own});
try {
 const button=ownPage.$('[data-action="student-request-accept"]');assert(button.disabled);
 await ownPage.api.studentCommands.refresh();assert(ownPage.$('[data-action="student-request-accept"]').disabled,'Busy/refresh binding does not undo shared eligibility');
 assert(ownPage.$('[data-student-request-result]').textContent.includes('等待教练处理'));
 assert(!ownPage.$('[data-student-request-result]').textContent.includes('教练提出了新方案'));
}finally{ownPage.close();}
console.log('Student request conversation PASS: visible booking workspace, durable ordinary two-party replies, unchanged proposal version/price/no holds, shared accept eligibility after own reply/reload, exact-version agreement and proposer protection. In-process transport, not independent HTTP/browser.');
