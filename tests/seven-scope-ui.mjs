import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/coach-entry.js';export * as owner from './js/core/state.js';export {renderCoachPage} from './js/coach/render.js';export {getPlanningScope} from './js/coach/availability/planner-state.js';`},bundle:true,write:false,format:'iife',globalName:'sevenUI'})).outputFiles[0].text;
const dom=new JSDOM(fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://seven.test/coach/',runScripts:'outside-only',pretendToBeVisual:true,beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T15:00:00Z']));}};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};}});
try{
 const w=dom.window,d=w.document;installStaticServiceTransport(w);w.eval(code);await w.sevenUI.ready;const a=w.sevenUI;
 d.querySelector('[data-coach-panel="availabilityPanel"]').click();
 a.owner.addAvailabilityBlocks([{id:'not-discarded',coachId:'maya',date:'2035-01-08',start:'20:00',end:'20:30',reason:'retained'}]);a.renderCoachPage();
 const content=()=>{const s=a.owner.readScheduleState();return JSON.stringify([s.slots,s.blockedExceptions,s.scheduling.templates,s.scheduling.dateOverrides]);};
 const before=content(),published=JSON.stringify(a.owner.readScheduleState().publishedSlots),storage=JSON.stringify({...w.localStorage});
 let confirmations=0;w.confirm=()=>{confirmations++;return false;};
 for(const mode of ['dates','weekly','dates']){
  const radio=d.querySelector(`[name="coachArrangementMode"][value="${mode}"]`);radio.closest('label').click();
  assert.equal(a.getPlanningScope().mode,mode);assert(radio.checked);assert.equal(content(),before);assert.equal(a.owner.readAvailabilityChanges().dirty,true);
 }
 assert.equal(confirmations,0);assert.equal(d.getElementById('coachArrangementGuard'),null);assert.equal(d.getElementById('discardCoachArrangementDraft'),null);
 assert.equal(JSON.stringify(a.owner.readScheduleState().publishedSlots),published);assert.equal(JSON.stringify({...w.localStorage}),storage);
 // R-002: arrangement switches are context, not undo steps: undo/redo act on the earlier block edit and keep the mode.
 assert(a.owner.undoAvailabilityDraft().ok);a.renderCoachPage();assert(d.getElementById('coachArrangementFree').checked);
 assert.equal(a.owner.readScheduleState().blockedExceptions.some(row=>row.id==='not-discarded'),false);assert.equal(a.owner.readAvailabilityHistory().canUndo,false);
 assert(a.owner.redoAvailabilityDraft().ok);a.renderCoachPage();assert(d.getElementById('coachArrangementFree').checked);
 const unordered=json=>JSON.parse(json).map(rows=>rows.map(row=>JSON.stringify(row)).sort());assert.deepEqual(unordered(content()),unordered(before),'Redo restores the same records (restore may re-sort slots)');
 console.log('Seven scope UI PASS: actual entry/native label-radio dirty switching, no confirmation/discard/hidden owner, exact content preservation, no publication/storage write, mode switches outside undo/redo. jsdom, NO browser/TCP.');
}finally{dom.window.close();}
