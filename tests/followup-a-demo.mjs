import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from 'esbuild';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
import { serializeSlots, decodeSchedule } from '../js/domain/schedule-codec.mjs';
const key='ice-skating-coach-booking-slots-v12',now='2035-01-01T15:00:00Z',bundles=new Map();
async function page(role='student',stored={},suffix='?access=full') {
 if(!bundles.has(role))bundles.set(role,(await build({stdin:{contents:`import {ready} from './js/${role}-entry.js'; export const boot=ready.then(async started=>({started,...await import('./js/core/state.js'),...await import('./js/${role}/app.js'),...await import('./js/student/filter-controls.js'),${role==='coach'?"...await import('./js/coach/bookings/request-actions.js'),":""}}));`,resolveDir:path.resolve('.')},bundle:true,write:false,format:'iife',globalName:'demoTest'})).outputFiles[0].text);
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!e.message.includes('Could not parse CSS'))errors.push(e);});
 const dom=new JSDOM(fs.readFileSync(`${role}/index.html`,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:`http://localhost:63342/website/${role}/index.html${suffix}`,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,NativeDate=w.Date;w.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return new NativeDate(now).getTime();}};
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>true;
 installStaticServiceTransport(w);for(const[k,v]of Object.entries(stored))w.localStorage.setItem(k,v);w.eval(bundles.get(role));const api=await w.demoTest.boot;assert(api.started.ok,JSON.stringify(api.started));
 const $=s=>{const el=w.document.querySelector(s);assert(el,s);return el;};
 return {w,doc:w.document,api,$,dump:()=>Object.fromEntries(Object.keys(w.localStorage).map(k=>[k,w.localStorage.getItem(k)])),close(){try{api[`initialize${role==='coach'?'Coach':'Student'}App`]().destroy();assert.deepEqual(errors,[]);}finally{w.close();}}};
}
const wait=async p=>{for(let i=0;i<100;i++){if(p())return;await new Promise(r=>setTimeout(r,2));}assert.fail('local operation did not settle');};
let stored, coachStale;
const p=await page();
try {
 const {$,api,w,doc}=p;
 const title=$('#studentRequestEntry').parentElement;assert.equal(title.querySelector('h3').textContent,'预约课程');
 assert($('#studentRequestEntry svg'));assert(!title.querySelector('p'),'No standalone guidance block');
 assert.equal($('#studentServiceRecords').hidden,false);
 const rows=api.readScheduleState().bookingRequests.filter(r=>r.demoStudentScenario);assert.equal(rows.length,4);
 assert.equal(doc.querySelectorAll('[data-student-request-select]').length,4);assert(rows.some(r=>r.status==='agreed'));assert(rows.some(r=>r.endedBy?.role==='coach'));
 const thread=rows.find(r=>r.id.includes('conversation'));
 $(`[data-student-request-select="${thread.id}"]`).click();assert($('.student-request-events').textContent.includes('起跳'));
 coachStale=p.dump();
 const form=$('form[data-student-request-message]');form.elements.message.value='想先练习落冰稳定性';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await wait(()=>$('.student-request-events').textContent.includes('落冰稳定性'));
 assert.equal(api.readScheduleState().bookingRequests.find(r=>r.id===thread.id).events.at(-1).message,'想先练习落冰稳定性');
 // Existing form is still shared; single applied coach auto-fills but stays editable.
 api.selectStudentCoach('alex');api.applyStudentFilters();$('#studentRequestEntry [data-action="new-student-request"]').click();
 assert.equal($('#studentRequestCoach').value,'alex');assert.equal($('#studentRequestCoach').disabled,false);
 $('#studentRequestCoach').value='maya';$('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal($('#studentRequestCoach').value,'maya');
 $('[data-student-close="studentRequestDialog"]').click();
 stored=p.dump();assert.equal(JSON.parse(stored[key]).studentRequestDemoVersion,1);
}finally{p.close();}
// A coach loaded from the same local envelope sees and can reply to the exact thread.
const coach=await page('coach',coachStale);
try {
 const {$,api,w}=coach;const id='demo-student-request-conversation-v1';assert(api.readScheduleState().bookingRequests.some(r=>r.id===id));
 api.openCoachRequestWorkspace(id);assert.equal($('#coachRequestId').value,id);
 assert(!api.readScheduleState().bookingRequests.find(r=>r.id===id).events.some(e=>e.message?.includes('落冰稳定性')));
 for(const [key,value] of Object.entries(stored)) w.localStorage.setItem(key,value);
 $('#coachRequestReply').value='好的，下一次我们先做落冰检查。';$('#sendCoachRequestReply').click();
 assert(api.readScheduleState().bookingRequests.find(r=>r.id===id).events.some(e=>e.message?.includes('落冰检查')));
 assert(api.readScheduleState().bookingRequests.find(r=>r.id===id).events.some(e=>e.message?.includes('落冰稳定性')),'Coach refresh-before-local-write keeps the newer student reply');stored=coach.dump();
}finally{coach.close();}
const reload=await page('student',stored);
try {
 const id='demo-student-request-conversation-v1';reload.$(`[data-student-request-select="${id}"]`).click();assert(reload.$('.student-request-events').textContent.includes('落冰检查'));
 assert.equal(reload.api.readScheduleState().bookingRequests.filter(r=>r.demoStudentScenario).length,4);
 const raw=JSON.parse(reload.dump()[key]);raw.bookingRequests=raw.bookingRequests.filter(r=>r.id!==id);stored={...reload.dump(),[key]:JSON.stringify(raw)};
}finally{reload.close();}
const removed=await page('student',stored);try{assert(!removed.api.readScheduleState().bookingRequests.some(r=>r.id==='demo-student-request-conversation-v1'),'Marker prevents readding intentionally removed example');}finally{removed.close();}
// First migration preserves all existing rows, unknown envelope fields, and reserved-ID collisions.
const canarySlot={id:'user-booking',coachId:'maya',date:'2035-01-08',start:'09:00',end:'09:30',location:'Zoom',booked:true,status:'Booked',student:{name:'Existing',email:'private@test'},unknown:{keep:[1]}};
const existing=[{id:'user-request',status:'ended',unknown:{keep:1}},{id:'demo-student-request-pending-v1',status:'ended',unknown:{collision:'keep'}}];
const encoded=serializeSlots([canarySlot],{bookingRequests:existing,unknownEnvelope:{keep:true}});
const preserved=await page('student',{[key]:encoded});try{const raw=JSON.parse(preserved.dump()[key]);assert.deepEqual(raw.bookingRequests.slice(0,2),existing);assert.deepEqual(raw.unknownEnvelope,{keep:true});assert.deepEqual(decodeSchedule(preserved.dump()[key]).slots,decodeSchedule(encoded).slots);assert.equal(raw.bookingRequests.filter(r=>r.id==='demo-student-request-pending-v1').length,1);}finally{preserved.close();}
const publicPage=await page('student',{},'?view=public&access=full');try{assert.equal(publicPage.doc.querySelectorAll('[data-student-request-select]').length,0);assert(!JSON.parse(publicPage.dump()[key]||'{}').studentRequestDemoVersion);}finally{publicPage.close();}
// Local failures are honest and retain the same shared form; double submits create one row.
const localForm=await page();
try {
 const {$,api,w}=localForm;const before=api.readScheduleState().bookingRequests.length,slots=JSON.stringify(api.readScheduleState().publishedSlots);
 $('#studentRequestEntry [data-action="new-student-request"]').click();
 $('#studentRequestDate').value='2035-01-08';$('#studentRequestStart').value='12:00';$('#studentRequestEnd').value='12:30';$('#studentRequestLocation').value='Zoom';$('#studentRequestMessage').value='Keep this local draft';
 const submit=()=>$('#studentRequestForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal($('#studentRequestCoach').value,'');assert.equal($('#studentRequestCoach').options[0].textContent,'请选择教练');assert($('#studentRequestCoach').required);assert($('#studentRequestCoach').validity.valueMissing);
 submit();assert.equal(api.readScheduleState().bookingRequests.length,before,'Default empty target cannot create a local Demo request');
 $('#studentRequestCoach').value='maya';$('#studentRequestCoach').dispatchEvent(new w.Event('change',{bubbles:true}));$('#studentRequestLocation').value='Zoom';
 const original=w.Storage.prototype.setItem;w.Storage.prototype.setItem=function(){throw Error('Synthetic local write failure');};
 submit();await wait(()=> $('[data-demo-operation-feedback]').textContent.includes('草稿已保留'));
 assert($('#studentRequestDialog').open);assert.equal($('#studentRequestMessage').value,'Keep this local draft');assert.equal(api.readScheduleState().bookingRequests.length,before);
 w.Storage.prototype.setItem=original;$('[data-demo-operation-feedback] [data-student-service="refresh"]').click();
 await wait(()=>!$('#studentRequestForm button[type="submit"]').disabled);
 submit();submit();await wait(()=>!$('#studentRequestDialog').open);
 assert.equal(api.readScheduleState().bookingRequests.length,before+1);assert.equal(JSON.stringify(api.readScheduleState().publishedSlots),slots);
}finally{localForm.close();}
console.log('Followup A demo PASS: title inline action, local four states/context, real local reply shared with coach and reload, editable single-filter prefill, one-time non-destructive seed/collision/deletion marker, no public leakage. Local jsdom/storage only, no service claim.');
