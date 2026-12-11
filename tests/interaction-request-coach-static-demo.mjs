import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
const code=(await build({stdin:{contents:`
export {ready} from './js/coach-entry.js';
export async function api(){return {owner:await import('./js/core/state.js'),requests:await import('./js/coach/bookings/request-actions.js'),app:await import('./js/coach/app.js'),config:await import('./js/core/config.js')};}
`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'demoTest'})).outputFiles[0].text;
const errors=[],calls=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
const dom=new JSDOM(fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'http://localhost:63342/website/coach/index.html?access=full',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
const w=dom.window,d=w.document;
w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};
w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
w.fetch=async(url,options={})=>{calls.push({url,method:options.method||'GET'});return {ok:false,status:404,headers:new Headers({'content-type':'text/html'}),text:async()=>'<html>404 static preview</html>'};};
try {
 w.eval(code);const started=await w.demoTest.ready;assert.equal(started.ok,true);
 const api=await w.demoTest.api();assert.equal(api.config.readServiceContext().mode,'demo');
 const date=new Date(Date.now()+5*86400000).toISOString().slice(0,10);
 const request={id:'synthetic-demo-request',coachId:'maya',type:'new-booking',student:{name:'Demo student'},status:'negotiating',waitingFor:'coach',proposerRole:'student',acceptedBy:['student'],createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),proposal:{version:1,date,start:'12:00',end:'12:30',location:'Zoom',duration:30,price:60},events:[]};
 api.owner.fixture.installDraftSlots([]);api.owner.publishAvailabilityDraft();api.owner.publishBookingRequests([request]);
 d.getElementById('coachPendingTrigger').click();
 assert.equal(d.getElementById('coachRequestWorkspace').hidden,false,'Everyday static coach entry reaches request workspace');
 const note=d.querySelector('[data-coach-request-mode-note]');assert.equal(note.hidden,false);assert(note.textContent.includes('仅保存在此浏览器'));assert(note.textContent.includes('不会发送给真实学生'));
 const slots=JSON.stringify(api.owner.readScheduleState().slots);
 d.getElementById('coachRequestReply').value='demo reply';d.getElementById('sendCoachRequestReply').click();
 assert.equal(d.getElementById('coachRequestId').value,request.id);assert(d.getElementById('coachRequestConversation').textContent.includes('demo reply'));
 assert.equal(JSON.stringify(api.owner.readScheduleState().slots),slots);
 const saved=JSON.parse(w.localStorage.getItem(api.config.slotsStorageKey));
 assert(saved.bookingRequests.find(r=>r.id===request.id).events.some(e=>e.message==='demo reply'),'Demo local persistence remains real browser storage, not a fake server receipt');
 assert.equal(calls.filter(c=>c.method==='POST').length,0,'Static mode does not send requests to an invented backend');
 assert.equal(d.querySelectorAll('[data-coach-request-mode-note] a').length,0,'No guessed live service/token URL');
 assert.deepEqual(errors,[]);api.app.initializeCoachApp().destroy();
}finally{w.close();}
console.log('Static 63342 coach-path contract PASS: actual startup enters demo on injected static API absence; pending entry reachable, explicit browser-only/no-real-recipient notice, local reply persists without any POST. JSDOM/static-response injection, not live 63342/browser E2E.');
