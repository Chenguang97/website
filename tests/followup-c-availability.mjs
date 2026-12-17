import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/coach-entry.js';export {initializeCoachApp} from './js/coach/app.js';export * as owner from './js/core/state.js';export {getPlanningScope} from './js/coach/availability/planner-state.js';`},bundle:true,write:false,format:'iife',globalName:'followupC'})).outputFiles[0].text;
const theme=fs.readFileSync('css/design-system.css','utf8'),tokens=Object.fromEntries([...theme.split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([,k,v])=>[k,v]));
const sheet=file=>fs.readFileSync(file,'utf8').replace(/@import\s+url\("([^"]+)"\);/g,(_,ref)=>sheet(path.resolve(path.dirname(file),ref)));
const resolve=css=>{for(let i=0;i<12;i++)css=css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g,(m,k,f)=>tokens[k]||f||m);return css;};
const html=fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g,(_,ref)=>`<style>${resolve(sheet(path.resolve('coach',ref)))}</style>`);
const dom=new JSDOM(html,{url:'https://followup-c.test/coach/',runScripts:'outside-only',pretendToBeVisual:true,beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T15:00:00Z']));}};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};}});
try {
 const w=dom.window,d=w.document;installStaticServiceTransport(w);w.eval(code);await w.followupC.ready;const api=w.followupC;
 d.querySelector('[data-coach-panel="availabilityPanel"]').click();
 const weekly=d.getElementById('coachArrangementWeekly'),free=d.getElementById('coachArrangementFree'),row=d.querySelector('.availability-week-row'),title=d.getElementById('availabilityWeekTrigger');
 const show=input=>input.closest('label').dispatchEvent(new w.MouseEvent('pointerover',{bubbles:true,relatedTarget:d.body}));
 const visible=()=>d.querySelectorAll('.coach-mode-tooltip:not([hidden])').length;
 const before=JSON.stringify(api.owner.readScheduleState()),storage=JSON.stringify({...w.localStorage});
 show(weekly);assert.equal(visible(),1,'actual planner lifecycle mounts tooltip owner');
 weekly.dispatchEvent(new w.MouseEvent('pointerout',{bubbles:true,relatedTarget:d.body}));assert.equal(visible(),0);
 const date=d.getElementById('calendarWeekStart').value,heading=d.getElementById('availabilityWeekRange').textContent;
 for(const method of ['dropdownPanel','calendarPanel','dropdownPanel','calendarPanel']){
  show(weekly);d.querySelector(`[data-method="${method}"]`).click();assert.equal(visible(),0,'view switch closes hovered explanation');
  assert.equal(d.querySelector('.availability-week-row'),row);assert.equal(d.getElementById('availabilityWeekTrigger'),title,'shared date navigation retains exact node identity');
  assert.equal(d.getElementById('calendarWeekStart').value,date);assert.equal(d.getElementById('availabilityWeekRange').textContent,heading);
  assert(!row.closest('[data-method-panel]'),'header stays outside replaceable views');
  assert.equal(w.getComputedStyle(d.querySelector('.availability-shared-week')).borderBottomWidth,'0px');
  assert.equal(w.getComputedStyle(d.querySelector('.dropdown-open-panel')).borderTopWidth,'0px');
  assert.notEqual(w.getComputedStyle(d.querySelector('#dragCalendar .calendar-cell')).borderBottomWidth,'0px','calendar cell boundary remains');
 }
 assert.equal(JSON.stringify(api.owner.readScheduleState()),before,'hover/view changes never edit schedules or context');assert.equal(JSON.stringify({...w.localStorage}),storage);
 const content=()=>{const s=api.owner.readScheduleState();return JSON.stringify([s.slots,s.blockedExceptions,s.scheduling.templates,s.scheduling.dateOverrides,s.publishedSlots]);};
 const protectedBefore=content();
 for(const input of [free,weekly]){show(input);input.closest('label').click();assert.equal(visible(),0);assert.equal(api.getPlanningScope().mode,input.value);assert.equal(content(),protectedBefore,'original weekly/date/booking data preserved across mode changes');}
 api.initializeCoachApp().destroy();show(weekly);assert.equal(visible(),0,'app teardown removes tooltip event ownership');
 console.log('followup-c-availability PASS: actual entry/lifecycle, one common navigation node across both views, viewed week preserved, two decorative borders gone/grid retained, mode business data preserved and tooltip cleanup. Real rects are browser-only.');
} finally { dom.window.close(); }
