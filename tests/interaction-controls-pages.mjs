import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import { freshStudentExperience } from './fixtures/student-experience.mjs';
const theme=fs.readFileSync('css/design-system.css','utf8');
const tokens=Object.fromEntries([...theme.split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([,k,v])=>[k,v]));
const resolve=css=>{for(let i=0;i<12;i++)css=css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g,(m,k,f)=>tokens[k]||f||m);return css;};
const sheet=file=>fs.readFileSync(file,'utf8').replace(/@import\s+url\("([^"]+)"\);/g,(_,ref)=>sheet(path.resolve(path.dirname(file),ref)));
const source=(await build({stdin:{resolveDir:process.cwd(),contents:`export {initializeStudentAccountSections} from './js/student/account-view.generated.js';export {createLiquidSwitchMotion} from './js/ui/liquid-switch-motion.js';export {initializeCoachTabMotion} from './js/coach/tab-motion.js';`},bundle:true,write:false,format:'iife',globalName:'controls'})).outputFiles[0].text;
for(const role of ['student','coach']){
 const html=fs.readFileSync(`${role}/index.html`,'utf8').replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g,(_,ref)=>`<style>${resolve(sheet(path.resolve(role,ref)))}</style>`);
 const dom=new JSDOM(html,{pretendToBeVisual:true,runScripts:'outside-only'}),w=dom.window,d=w.document,owned=[];
 try{
  w.eval(source);w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
  // Account Tabs are retired. Check the actual continuous account markup;
  // shared motion below still exercises every real page/calendar switch.
  const account=d.querySelector(role==='student'?'#studentAccountForm':'#coachProfileForm');assert(account);
  assert.equal(account.querySelectorAll('[data-account-tab],[role="tablist"],.account-section-tabs,.account-section-tab').length,0);
  if(role==='student')owned.push(w.controls.initializeStudentAccountSections(account));
  const panels=[...account.querySelectorAll('[data-account-section]')];
  assert.equal(panels.length,role==='student'?3:2);
  assert.equal(panels.filter(panel=>!panel.hidden).length,role==='student'?1:2);
  assert(panels.every(panel=>panel.querySelector('[data-section-summary]')&&panel.querySelector('[data-section-edit]')&&panel.querySelector('[data-section-save]')&&panel.querySelector('[data-section-cancel]')));
  if(role==='student')assert.equal(account.querySelectorAll('.account-sidebar [data-account-link]').length,3);
  else assert(account.querySelector('.account-private-section [data-coach-login-email]'));
  const groups=[d.querySelector('.primary-page-tabs'),...d.querySelectorAll('.liquid-switch,.student-view-mode-buttons')];
  for(const [i,root]of [...new Set(groups)].entries()){
   const buttons=[...root.children].filter(n=>n.tagName==='BUTTON');if(buttons.length<2)continue;
   const attr=buttons.some(b=>b.hasAttribute('aria-pressed'))?'aria-pressed':'aria-selected';
   const controller=role==='coach'&&root.classList.contains('primary-page-tabs')?w.controls.initializeCoachTabMotion(buttons):w.controls.createLiquidSwitchMotion(buttons,{id:`${role}-${i}`,selectedAttribute:attr});owned.push(controller);
   assert.equal(root.querySelectorAll(':scope > svg.liquid-switch-surface').length,1);
   for(const button of buttons){const s=w.getComputedStyle(button);assert.equal(s.backgroundColor,'rgba(0, 0, 0, 0)','one SVG, no static second selected background');assert.equal(s.boxShadow,'none');}
   const target=buttons.at(-1);buttons.forEach(button=>{button.classList.toggle('active',button===target);button.setAttribute(attr,String(button===target));});controller.animate(target,{animate:false});
   assert.equal(root.querySelector('path').parentElement.hasAttribute('filter'),false);
   target.focus();assert.equal(d.activeElement,target);
  }
  // Default/read/edit projection is covered by followup-d-layout; no synthetic
  // retired-account widget or obsolete 13px override is reintroduced here.
  const primary=d.querySelector(role==='student'?'#bookingForm button[type="submit"]':'#saveAvailability');
  assert(primary.classList.contains('primary-button'));assert.notEqual(w.getComputedStyle(primary).backgroundColor,'rgba(0, 0, 0, 0)');
  const apply=d.querySelector(role==='student'?'.student-filter-toggle':'[data-student-action="apply"]');assert(apply.classList.contains('ghost-button'));assert.notEqual(w.getComputedStyle(primary).backgroundColor,w.getComputedStyle(apply).backgroundColor,'apply is secondary');
  if(role==='student'){assert.equal(w.getComputedStyle(apply).width,'auto');assert.equal(w.getComputedStyle(apply).marginLeft,'auto');}
  else assert(d.getElementById('deleteCoachWorkTime').classList.contains('danger-button'));
 }finally{owned.forEach(c=>c?.destroy());w.close();}
}
const page=await freshStudentExperience();
try{
 const {doc,api}=page,before=JSON.stringify(page.store.readWorkspace());
 assert(doc.querySelector('.student-view-mode-buttons .student-view-liquid'),'day/week now uses shared surface in actual student mount');
 doc.querySelector('[data-view-mode="day"]').click();await Promise.resolve();page.flush(120);assert.equal(api.getStudentViewMode(),'day');
 assert.equal(doc.querySelector('[data-view-mode="day"]').getAttribute('aria-pressed'),'true');
 doc.querySelector('[data-view-mode="week"]').click();await Promise.resolve();page.flush(120);assert.equal(api.getStudentViewMode(),'week');
 assert.equal(JSON.stringify(page.store.readWorkspace()),before,'view-only decoration never saves business data');
}finally{await page.close();}
console.log('interaction-controls-pages PASS: actual two-page cascade/group ownership, native focus, one surface/no double background, primary/secondary/danger roles, actual student day/week switching and business data preservation.');
