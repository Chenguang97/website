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
const source=(await build({stdin:{resolveDir:process.cwd(),contents:`export {createLiquidSwitchMotion} from './js/ui/liquid-switch-motion.js';export {initializeCoachTabMotion} from './js/coach/tab-motion.js';`},bundle:true,write:false,format:'iife',globalName:'controls'})).outputFiles[0].text;
for(const role of ['student','coach']){
 const html=fs.readFileSync(`${role}/index.html`,'utf8').replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g,(_,ref)=>`<style>${resolve(sheet(path.resolve(role,ref)))}</style>`);
 const dom=new JSDOM(html,{pretendToBeVisual:true,runScripts:'outside-only'}),w=dom.window,d=w.document,owned=[];
 try{
  w.eval(source);w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
  const account=d.createElement('div');account.className='account-section-tabs';account.setAttribute('role','tablist');account.innerHTML='<button class="account-section-tab" role="tab" aria-selected="true">基本资料</button><button class="account-section-tab" role="tab" aria-selected="false">滑冰资料</button><button class="account-section-tab" role="tab" aria-selected="false">偏好设置</button>';d.body.append(account);
  const groups=[account,d.querySelector('.primary-page-tabs'),...d.querySelectorAll('.liquid-switch,.student-view-mode-buttons')];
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
  assert.equal(w.getComputedStyle(account.querySelector('button')).fontSize,'13px','D account contract is visually lighter');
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
