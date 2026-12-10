import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM } from 'jsdom';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
import { confirmStudentDate } from './fixtures/student-date-picker.mjs';
const source = (await build({ stdin: { contents: `import {ready} from './js/student-entry.js'; window.ready=ready; export * from './js/student/filter-controls.js'; export * from './js/student/render.js'; export {initializeStudentApp} from './js/student/app.js'; export {fixture,publishAvailabilityDraft} from './js/core/state.js';`, resolveDir: process.cwd() }, bundle:true,write:false,format:'iife',globalName:'ports' })).outputFiles[0].text;
const dom = new JSDOM(fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''), {url:'https://filters.test/student/?access=full',runScripts:'outside-only',pretendToBeVisual:true});
try {
 const w=dom.window,d=w.document;installStaticServiceTransport(w);w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const Native=w.Date;w.Date=class extends Native{constructor(...args){super(...(args.length?args:['2035-01-01T07:00:00']))}static now(){return new Native('2035-01-01T07:00:00').getTime()}};
 w.eval(source);await w.ready;const api=w.ports; const $=s=>{const n=d.querySelector(s);assert(n,s);return n};
 const coaches=[...api.getStudentFilterInputs('studentCoachFilter')],rinks=[...api.getStudentFilterInputs('studentRinkFilter')];assert(coaches.length>=3);assert(rinks.length>=3);
 const slots=coaches.flatMap((coachId,c)=>rinks.map((location,r)=>({id:`s-${c}-${r}`,coachId,location,date:'2035-01-08',start:'09:00',end:'12:00',booked:false})));
 api.fixture.installDraftSlots(slots);assert(api.publishAvailabilityDraft().ok);confirmStudentDate(d,'2035-01-08');
 const ids=()=>[...new Set([...d.querySelectorAll('#studentSlots [data-ids]')].flatMap(n=>n.dataset.ids.split(',')))].sort();const full=ids();assert(full.length);assert.equal(new Set(full.map(id=>slots.find(s=>s.id===id).coachId)).size,3);
 const facts=JSON.stringify(api.fixture.inspect()),storage=JSON.stringify({...w.localStorage});
 for(const [name,items,panel,field,search] of [['studentCoachFilter',coaches,'coach','coachId','#studentCoachSearch'],['studentRinkFilter',rinks,'rink','location','#studentRinkSearch']]){
  const input=value=>$(`input[name="${name}"][value="${value}"]`);const all=()=>input('all');
  const verify=(selected,applied=false)=>{assert.deepEqual([...api.getStudentFilterInputs(name)],items.filter(x=>selected.includes(x)));for(const x of items)assert.equal(input(x).checked,selected.includes(x));assert.equal(all().checked,selected.length===items.length);assert.equal(all().indeterminate,selected.length>0&&selected.length<items.length);assert($(search).placeholder.includes(selected.length===items.length?'全部':`已选 ${selected.length}`));if(applied)assert.deepEqual(ids(),full.filter(id=>selected.includes(slots.find(s=>s.id===id)[field])))};
  const apply=()=> $(`[data-student-filter-panel="${panel}"]`).click();verify(items,true);
  input(items[1]).click();verify(items.filter(x=>x!==items[1]));assert.deepEqual(ids(),full,'Draft exclusion does not apply early');apply();verify(items.filter(x=>x!==items[1]),true);
  input(items[1]).click();verify(items);apply();verify(items,true);
  all().click();verify([]);assert.deepEqual(ids(),full);apply();verify([],true);assert.equal(d.querySelectorAll('#studentSlots [data-action="choose-time"]').length,0);
  api.renderStudentPage();verify([],true);api.refreshStudentFilterCatalog();verify([],true);api.renderStudentFilterControls();verify([],true);api.initializeStudentApp().destroy();api.initializeStudentApp();verify([],true);
  all().click();verify(items);apply();verify(items,true);
  // Removing the last chip is still an explicit empty selection.
  all().click();input(items[0]).click();apply();api.removeStudentFilterChip(name,items[0]);assert.equal(api.getStudentFilterInputs(name).size,0);api.applyStudentFilters();api.renderStudentPage();verify([],true);
  all().click();apply();verify(items,true);
 }
 assert.equal(JSON.stringify(api.fixture.inspect()),facts);assert.equal(JSON.stringify({...w.localStorage}),storage,'Selection and rendering never save business data');
 const owner=api.getStudentFilterInputs('studentCoachFilter');owner.clear();assert.equal(api.getStudentFilterInputs('studentCoachFilter').size,3);
} finally {dom.window.close()}
console.log('Seven filters student PASS: >=3 coach/rink options full→exclude middle→re-add→none→all, native checked+mixed/count/chips and actual source rows at every Apply; zero survives render/catalog/remount paint; detached reads, zero business/storage writes.');
