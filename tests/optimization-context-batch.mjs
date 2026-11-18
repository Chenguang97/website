import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
import {build} from './fixtures/owner-build.mjs';
import {installStaticServiceTransport} from './fixtures/static-service.mjs';
const source=(await build({stdin:{resolveDir:process.cwd(),contents:`
 import {ready} from './js/coach-entry.js'; export {ready};
 export * from './js/core/state.js';
 export {getCoachOptimizationInputs} from './js/core/scheduling-rules.js';
 export {createSchedulingConfig} from './js/domain/scheduling-config.mjs';
 export {generateScheduleDraft} from './js/coach/availability/planner-actions.js';
 export {setOptimizationPreset} from './js/coach/availability/planner-state.js';
 export {resetSchedulingSettingsEditor} from './js/coach/availability/planner-render.js';
`},bundle:true,write:false,format:'iife',globalName:'batchTest'})).outputFiles[0].text;
const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!String(e).includes('Could not parse CSS'))errors.push(String(e));});
const dom=new JSDOM(readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://batch.test/coach/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
try {
 const w=dom.window;const NativeDate=w.Date;
 w.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:['2035-01-01T08:00:01Z']));}static now(){return new NativeDate('2035-01-01T08:00:01Z').getTime();}};
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.confirm=()=>true;
 installStaticServiceTransport(w);w.eval(source);const api=w.batchTest;await api.ready;
 const coachId='maya',location='Polar Ice Rink';
 const slots=Array.from({length:7},(_,i)=>({id:'day-'+i,coachId,date:'2035-01-0'+(i+1),start:'08:00',end:'17:00',location,booked:false,unknown:{keep:i}}));
 const booking={id:'booking',coachId,date:'2035-01-01',start:'10:00',end:'10:30',location,booked:true,status:'Booked',lessonPrice:127.25,unknown:{keep:[1]}};
 api.fixture.installDraftSlots([...slots,booking]);
 const config=api.createSchedulingConfig([location]);config.enabled=true;config.workHoursSource='availability';config.lunch.mode='none';api.setSchedulingConfig(coachId,config);assert(api.publishAvailabilityDraft().ok);api.resetSchedulingSettingsEditor();
 const now=new w.Date('2035-01-01T09:15:01');const dates=slots.map(row=>row.date);
 const inputs=api.getCoachOptimizationInputs(coachId,dates,config,now);now.setHours(14);
 assert.equal(inputs[0].currentMinute,555);assert.equal(inputs[0].notBefore,1020,'Already-started source is retained through its original end');
 assert(inputs.every(input=>input.bookings===inputs[0].bookings));assert(Object.isFrozen(inputs[0].bookings));
 const old=inputs[0].bookings;
 api.setOptimizationPreset('week');
 const generation=api.generateScheduleDraft();
 // The real controller yields after two dates. A business edit before its next
 // turn must reject the entire generation, not install a mixed-source preview.
 api.fixture.installDraftSlots([...api.readScheduleState().slots,{id:'later-edit',coachId,date:'2035-01-07',start:'18:00',end:'19:00',location,booked:false}]);
 await generation;assert.equal(api.readPlanningPreview(),null);assert.match(w.document.getElementById('coachSchedulerMessage').textContent,/已变化/);
 assert.equal(inputs[0].bookings,old);assert(!old.some(row=>row.id==='later-edit'));
 await api.generateScheduleDraft();const preview=api.readPlanningPreview();assert(preview);assert.equal(preview.days.length,7);
 assert.equal(JSON.stringify(api.readScheduleState().slots.find(row=>row.id==='booking')),JSON.stringify(booking));assert.deepEqual(errors,[]);
 console.log('Batch optimization PASS (real controller/jsdom): explicit single snapshot/clock, retained source cutoff, immutable inputs after owner edit, yield stale rejection, fresh seven-day preview and unchanged booking price/metadata.');
}finally{dom.window.close();}
