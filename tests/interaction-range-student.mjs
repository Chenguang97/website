import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
const source=(await build({stdin:{contents:`import {ready} from './js/student-entry.js';window.ready=ready;export * from './js/student/render.js';export * from './js/student/filter-controls.js';export * from './js/student/view-state.js';export * from './js/student/history-state.js';export * from './js/student/history-render.js';export {fixture,publishAvailabilityDraft} from './js/core/state.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'ports'})).outputFiles[0].text;
const dom=new JSDOM(fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://range.test/student/?access=full',runScripts:'outside-only',pretendToBeVisual:true});
try{
 const w=dom.window,d=w.document;installStaticServiceTransport(w);w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};const Native=w.Date;w.Date=class extends Native{constructor(...args){super(...(args.length?args:['2035-01-01T07:00:00']))}static now(){return new Native('2035-01-01T07:00:00').getTime()}};w.eval(source);await w.ready;
 const api=w.ports,$=s=>{const n=d.querySelector(s);assert(n,s);return n},slot=(id,start,end,extra={})=>({id,coachId:'maya',date:'2035-01-08',start,end,location:'Zoom',booked:false,...extra});
 api.fixture.installDraftSlots([slot('early','02:30','03:30'),slot('late','23:00','24:00',{coachId:'alex'}),slot('booked-early','02:35','03:05',{date:'2035-01-09',booked:true,student:{name:'Self'},status:'Booked',lessonName:'Existing',lessonPrice:60}),slot('booked-late','23:45','24:00',{date:'2035-01-09',coachId:'alex',booked:true,student:{name:'Self'},status:'Booked',lessonName:'Existing',lessonPrice:60})]);assert(api.publishAvailabilityDraft().ok);confirmStudentDate(d,'2035-01-08');
 const labels=host=>[...d.querySelectorAll(`${host} .calendar-time`)].map(n=>n.textContent),bounds=(host,start,last)=>{const a=labels(host);assert.equal(a[0],start);assert.equal(a.at(-1),last)};
 bounds('#studentSlots','02:30','23:45');const before=JSON.stringify(api.fixture.inspect()),storage=JSON.stringify({...w.localStorage});const applied=JSON.stringify([...api.readAppliedStudentFilters().coaches]);
 $('input[name="studentCoachFilter"][value="maya"]').click();const draft=JSON.stringify([...api.readDraftStudentFilters().coaches]);assert.notEqual(draft,applied);
 let fetches=0;const fetch=w.fetch;w.fetch=(...args)=>{fetches++;return fetch(...args)};
 for(let i=0;i<2;i++){$('[data-action="student-show-all-day"]').click();bounds('#studentSlots','00:00','23:45');assert.equal($('[data-action="student-show-all-day"]').textContent,'收起全天');$('[data-action="student-show-all-day"]').click();bounds('#studentSlots','02:30','23:45');assert.equal(JSON.stringify([...api.readAppliedStudentFilters().coaches]),applied);assert.equal(JSON.stringify([...api.readDraftStudentFilters().coaches]),draft)}
 assert.equal(fetches,0,'Changing presentation hours must not query/apply owner filters');
 // Apply exclusion and switch day. Only Alex late offers remain, and all actual starts stay reachable.
 $('[data-student-filter-panel="coach"]').click();bounds('#studentSlots','23:00','23:45');$('[data-view-mode="day"]').click();bounds('#studentDayAvailability','23:00','23:45');assert(d.querySelector('#studentDayAvailability [data-action="book"][data-start="23:00"]'));
 $('[data-action="student-show-all-day"]').click();bounds('#studentDayAvailability','00:00','23:45');$('[data-action="student-show-all-day"]').click();bounds('#studentDayAvailability','23:00','23:45');
 confirmStudentDate(d,'2035-01-09');bounds('#studentDayAvailability','06:00','17:45');
 api.changeStudentHistory({view:'calendar',date:'2035-01-08'});api.renderStudentOwnBookings();bounds('#studentOwnBookings','02:30','23:30');assert.equal($('[data-history-details="booked-early"]').style.gridRow,'7 / span 30');assert.equal($('[data-history-details="booked-late"]').style.gridRow,'1277 / span 15');
 assert.equal(JSON.stringify(api.fixture.inspect()),before);assert.equal(JSON.stringify({...w.localStorage}),storage);
}finally{dom.window.close()}
console.log('Interaction range student PASS: real early/late published offers, day/week exact source starts, pure full24h toggles preserve applied+draft filters/no network, filtering tightens range, empty-date default, history early/24:00 exact event geometry, no business/storage mutation.');
