import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { coachRequestTypeLabel, coachRequestStatusLabel, coachRequestResultLabel } from '../js/coach/bookings/request-view.mjs';
const bundle = (await build({ stdin: { contents: `
import { fixture, readScheduleState } from './js/core/state.js';
import { receiveCoachBookingRequests } from './js/coach/bookings/request-editor.js';
import { setCoachRequestFilter, setSelectedCoachRequestId, setCoachRequestBusy } from './js/coach/bookings/request-state.js';
import { renderCoachBookingRequests } from './js/coach/bookings/request-render.js';
import { acceptCurrentCoachRequest, endCurrentCoachRequest, sendCoachRequestReply, counterCurrentCoachRequest, extendCurrentCoachRequest } from './js/coach/bookings/request-actions.js';
window.test = {acceptCurrentCoachRequest, endCurrentCoachRequest, sendCoachRequestReply, counterCurrentCoachRequest, extendCurrentCoachRequest, fixture, readScheduleState, receiveCoachBookingRequests, setCoachRequestFilter, setSelectedCoachRequestId, setCoachRequestBusy, renderCoachBookingRequests};`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), { url: 'https://coach.test/coach/', runScripts: 'outside-only' });
try {
 const w=dom.window, d=w.document;
 w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 w.eval(bundle);
 const api=w.test, $=id=>d.getElementById(id);
 const request=(type,extra={})=>({id:'request',coachId:'maya',type,student:{name:'Student <safe>'},status:'negotiating',waitingFor:'coach',proposerRole:'student',createdAt:'2099-01-01T00:00:00Z',expiresAt:'2099-02-01T00:00:00Z',proposal:{version:1,date:'2099-01-10',start:'12:00',end:'12:30',location:'Zoom',price:77.35,duration:30},events:[],...extra});
 for(const type of ['special-booking','booking-change']) {
  const row=request(type,type==='booking-change'?{bookingId:'original'}:{});
  api.fixture.installRequests([row]); api.setCoachRequestFilter('all'); api.setSelectedCoachRequestId(row.id); api.receiveCoachBookingRequests(undefined,{reset:true});
  assert.equal($('coachRequestType').textContent,coachRequestTypeLabel(row));
  assert.equal($('acceptCoachRequest').hidden,false); assert.equal($('endCoachRequest').textContent,'拒绝请求');
  assert.equal($('coachPendingBadge').textContent,'1');
  assert($('coachRequestSummary').textContent.includes(type==='booking-change'?'原预约继续保留':'尚未形成预约'));
  const before=JSON.stringify(api.readScheduleState());
  $('coachRequestReply').value='preserved reply'; $('coachRequestPrice').value='81.25';
  api.setCoachRequestBusy(row.id,true); api.renderCoachBookingRequests();
  for(const id of ['acceptCoachRequest','endCoachRequest','extendCoachRequest','counterCoachRequest','sendCoachRequestReply','openCoachRequestProposal']) assert.equal($(id).disabled,true,id);
  api.receiveCoachBookingRequests(); assert.equal($('endCoachRequest').disabled,true,'refresh cannot unlock running operation');
  w.confirm=()=>assert.fail('Busy or terminal request must not open processing confirmation');
  for (const action of ['acceptCurrentCoachRequest','endCurrentCoachRequest','sendCoachRequestReply','counterCurrentCoachRequest','extendCurrentCoachRequest']) api[action]();
  assert.equal(d.querySelector('[data-confirm-dialog]'),null,'Busy or terminal request must not open processing confirmation');
  assert.equal(JSON.stringify(api.readScheduleState()),before,'Direct duplicate actions are guarded too');
  api.setCoachRequestBusy(row.id,false); api.receiveCoachBookingRequests();
  for(const id of ['acceptCoachRequest','endCoachRequest','extendCoachRequest','counterCoachRequest','sendCoachRequestReply','openCoachRequestProposal']) assert.equal($(id).disabled,false,id);
  assert.equal($('coachRequestReply').value,'preserved reply'); assert.equal($('coachRequestPrice').value,'81.25');
  assert.equal(JSON.stringify(api.readScheduleState()),before,'paint/busy may not change booking or requests');
  api.fixture.installRequests([request(type,{...row,waitingFor:'student',proposerRole:'coach'})]); api.receiveCoachBookingRequests();
  assert.equal($('acceptCoachRequest').hidden,true); assert.equal($('endCoachRequest').hidden,false,'counter proposal retains rejection and messaging');
  for(const status of ['agreed','ended','expired']) {
   const terminal={...row,status,endedBy:status==='ended'?{role:'coach',name:'Coach'}:undefined};
   api.fixture.installRequests([terminal]); api.setSelectedCoachRequestId(row.id); api.receiveCoachBookingRequests();
   assert.equal($('coachRequestStatus').textContent,coachRequestStatusLabel(terminal,status));
   assert($('coachRequestSummary').textContent.includes(coachRequestResultLabel(terminal,status)));
   assert.equal($('acceptCoachRequest').hidden,true); assert.equal($('endCoachRequest').hidden,true); assert.equal($('sendCoachRequestReply').disabled,true);
   const terminalFacts=JSON.stringify(api.readScheduleState());
   for (const action of ['acceptCurrentCoachRequest','endCurrentCoachRequest','sendCoachRequestReply','counterCurrentCoachRequest','extendCurrentCoachRequest']) api[action]();
  assert.equal(d.querySelector('[data-confirm-dialog]'),null,'Busy or terminal request must not open processing confirmation');
   assert.equal(JSON.stringify(api.readScheduleState()),terminalFacts);
  }
 }
 assert.equal($('coachRequestPrice').step,'0.01');
 assert.equal(d.querySelector('#coachRequestRecords safe'),null);
} finally { dom.window.close(); }
console.log('Seven coach requests workspace PASS: two types, pending badges, terminal results, original-preservation notices, actionable controls, busy receive/recovery and retained raw inputs. DOM harness, not real browser.');
