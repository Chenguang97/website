import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderStudentRequestWorkspace } from '../js/student/request-workspace-view.mjs';

const cases = [
  { status:'agreed', result:'约课已达成，请在我的预约查看课程。', label:'已达成' },
  { status:'agreed', bookingId:'original', result:'调整已达成，请在我的预约查看更新。', label:'已达成' },
  { status:'ended', endedBy:{role:'coach'}, result:'教练已拒绝此请求；未因此变更预约。', label:'教练已拒绝' },
  { status:'ended', endedBy:{role:'student'}, result:'请求已结束；未因此变更预约。', label:'已结束' },
  { status:'expired', result:'请求已到期；未因此变更预约。', label:'已到期' },
];
for(const item of cases) for(const draft of ['', '<img src=x> saved unsent draft']) {
 const request={id:'result',coachId:'coach1',type:item.bookingId?'booking-change':'special-booking',expiresAt:'2000-01-01T00:00:00Z',acceptedBy:['student','coach'],waitingFor:null,events:[],proposal:{date:'2035-01-08',start:'12:00',end:'12:30',location:'A',price:60,version:2},...item};
 const slot={id:item.bookingId||'created',specialRequestId:'result',booked:true,status:'Booked',date:'2035-01-08',start:'12:00',end:'12:30',location:'A',lessonPrice:60};
 const dom=new JSDOM(renderToStaticMarkup(renderStudentRequestWorkspace({requests:[request],selectedId:'result',data:{slots:[slot]},coachName:()=> 'Coach',instantLabel:()=> '2000',drafts:new Map([['result',draft]]),blocked:false})));
 try {
  const d=dom.window.document, detail=d.querySelector('#studentRequestDetail');
  assert.equal(detail.querySelectorAll('[data-student-request-result]').length,1,'Exactly one explanatory outcome');
  assert.equal(detail.querySelector('[data-student-request-result]').textContent,item.result);
  assert.equal(detail.querySelector('.student-request-status').textContent,item.label);
  assert(!detail.textContent.includes('此商议已结束或过期'),'Terminal states must never share the misleading blanket footer');
  const conversation=detail.querySelector('.student-request-conversation');
  assert(!conversation.textContent.includes(item.result),'Do not repeat the outcome in the conversation footer');
  assert.equal(detail.textContent.includes('当前预约：2035-01-08 12:00–12:30 · A · $60'),item.status==='agreed','Retain the agreed real current appointment only for agreed');
  assert.equal(detail.querySelector('form[data-student-request-message]'),null,'Terminal record cannot send a fresh reply');
  assert.equal(detail.querySelector('[data-action="student-request-accept"]'),null);
  assert.equal(detail.querySelector('.student-request-unsent')?.textContent||'',draft ? `未发送的草稿：${draft}` : '');
  assert.equal(detail.querySelector('.student-request-unsent img'),null,'Unsent external text remains safe');
 } finally {dom.window.close();}
}
console.log('Seven student request results PASS: agreed special/adjustment, coach rejection, student end, expiry; one precise outcome, no contradictory/repeated footer, agreed current appointment and safe unsent drafts retained.');
