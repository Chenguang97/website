import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { renderStudentRequestWorkspace } from '../js/student/request-workspace-view.mjs';
import { offerSessionsView } from '../js/student/offer-sessions.js';
const hostile = '<img src=x onerror=alert(1)>';
const offer = { location: 'A', matchingSessions: [{name: hostile,start:'09:00',end:'10:00',ticketPrice:0}], iceTicketIncluded:false };
const before = JSON.stringify(offer);
assert.equal(offerSessionsView(null),null);
assert.equal(offerSessionsView({...offer,location:'Zoom'}),null);
let dom = new JSDOM(renderToStaticMarkup(offerSessionsView(offer)));
assert.equal(dom.window.document.querySelector('img'),null);
assert(dom.window.document.body.textContent.includes(hostile));
assert(dom.window.document.body.textContent.includes('$0'));
assert.equal(JSON.stringify(offer),before);dom.window.close();
for (const [status, result] of [['agreed','约课已达成，请在我的预约查看课程。'],['expired','请求已到期；未因此变更预约。']]) {
 const request={id:'one',coachId:'c1',type:'special-booking',status,expiresAt:'2000-01-01T00:00:00Z',acceptedBy:['student','coach'],events:[],proposal:{date:'2035-01-08',start:'12:00',end:'12:30',price:60,version:1}};
 const view=renderStudentRequestWorkspace({requests:[request],selectedId:'one',data:{slots:[]},coachName:()=>hostile,instantLabel:()=> '2000',drafts:new Map([['one',hostile]]),blocked:false});
 dom=new JSDOM(renderToStaticMarkup(view));const d=dom.window.document;
 assert.equal(d.querySelectorAll('[data-student-request-result]').length,1);assert.equal(d.querySelector('[data-student-request-result]').textContent,result);
 assert.equal(d.querySelector('img'),null);assert.equal(d.querySelector('form'),null);assert(d.querySelector('.student-request-unsent').textContent.includes(hostile));dom.window.close();
}
console.log('React DTO/request projection PASS: terminal outcomes, retained unsent text, no unsafe markup, exact zero-price/session metadata, pure inputs. SSR/JSDOM not browser.');
