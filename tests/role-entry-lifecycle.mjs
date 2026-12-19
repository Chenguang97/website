import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now, open } from './product-domain-support/fixture.mjs';
import { answerConfirmDialogAndSettle } from './fixtures/confirm-dialog.mjs';
const json=(body,status=200)=>({status,ok:status<400,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
const tick=()=>new Promise(done=>setTimeout(done,0));
function code(role){return buildSync({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/${role}-entry.js';export async function api(){return {owner:await import('./js/core/state.js'),config:await import('./js/core/config.js'),client:(await import('./js/service/runtime.js')).productClient};}`},bundle:true,write:false,format:'iife',globalName:'entryTest'}).outputFiles[0].text;}
async function page(role,publicView=false,signed='c1'){
 const backend=setup();backend.store.transaction(()=>{const p=backend.store.readWorkspace();p.data.slots.push(open('public-now','09:00','11:00','A','coach1','2035-01-01'));p.data.coachProfiles.coach1.privateMemo='PRIVATE-PROFILE-CANARY';backend.store.writeWorkspace({expectedRevision:p.revision,data:p.data});});
 let cookie=backend.store.findUserById(signed),fail=true;const requests=[],errors=[];let confirmations=0;
 const vc=new VirtualConsole();vc.on('jsdomError',err=>{if(!/navigation.*not implemented|Not implemented: navigation/i.test(err.message))errors.push(err.message);});
 const dom=new JSDOM(fs.readFileSync(role+'/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:`https://entry.test/website/${role}/index.html${publicView?'?view=public&access=full':''}`,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  const Native=w.Date;w.Date=class extends Native{constructor(...a){super(...(a.length?a:[now]));}static now(){return +now;}};
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};
  w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.confirm=()=>{confirmations++;return false;};
  w.fetch=async(url,opts)=>{requests.push({url,opts});const actor=opts.credentials==='omit'?null:cookie;const path=new URL(url).pathname;
   if(path==='/api/auth/session')return json({service:true,user:actor,csrfToken:actor?'csrf':null});
   if(path==='/api/bootstrap')return json(backend.service.bootstrap(actor,now));
   if(path==='/api/auth/logout'){if(fail)return json({code:'unavailable',message:'Logout unavailable'},503);cookie=null;return json({service:true,user:null,csrfToken:null});}
   if(path==='/api/availability')return json({ok:true,revision:backend.store.readWorkspace().revision,slots:[]});
   throw Error('unexpected '+path);
  };
 }});
 dom.window.eval(code(role));const ready=await dom.window.entryTest.ready;assert.equal(ready.ok,true);const api=await dom.window.entryTest.api();
 return {dom,w:dom.window,d:dom.window.document,api,backend,requests,errors,cookie:()=>cookie,confirmations:()=>confirmations,allowLogout(){fail=false;}};
}
for(const signed of ['s1','c1','a1']){
 const p=await page('student',true,signed);
 try {
  assert.equal(p.api.client.readContext().publicView,true);assert.equal(p.api.client.readSession().user,null);assert.equal(p.cookie().id,signed);
  assert.equal(p.api.config.studentHasFullAccess,false,'access query cannot authenticate explicit service public view');
  assert.equal(p.api.owner.readScheduleState().slots.length,0);assert.equal(Object.keys(p.api.owner.readScheduleState().coachProfiles).length,0);
  assert.equal(p.d.body.textContent.includes('PRIVATE-PROFILE-CANARY'),false);assert.equal(p.d.body.textContent.includes(p.cookie().email),false);
  assert.equal(p.d.querySelector('[data-public-view]').textContent,'公开预览');assert.equal(p.d.querySelector('[data-auth-logout]'),null);
  assert(p.api.client.readBootstrap().data.availability.some(row=>row.hasOpenSlot));
  for(const row of p.api.client.readBootstrap().data.availability)assert.deepEqual(Object.keys(row).sort(),['date','end','hasOpenSlot','start']);
  for(const req of p.requests)assert.equal(req.opts.credentials,'omit');assert.equal(p.requests.some(r=>r.url.endsWith('/logout')),false);
  assert.equal((await p.api.client.executeCommand({})).code,'public-readonly');assert.equal(p.cookie().id,signed);assert.deepEqual(p.errors,[]);
 }finally{p.api.client.destroy();p.dom.window.close();}
}
{
 const p=await page('coach');
 try {
  const bio=p.d.getElementById('coachBio');bio.value='Keep unsaved';bio.dispatchEvent(new p.w.Event('input',{bubbles:true}));bio.focus();bio.setSelectionRange(2,5);
  const old=p.api.owner.readProfileState('coach1'),snapshot=JSON.stringify(old),button=p.d.querySelector('[data-auth-logout]');assert.equal(button.textContent,'退出登录');
  const activateLogout=()=>{if(p.d.querySelector('[data-account-panel]').hidden)p.d.querySelector('[data-account-trigger]').click();button.click();};
  activateLogout();assert.match(await answerConfirmDialogAndSettle(p.d,'cancel'),/退出当前账号/);await tick();assert.equal(p.confirmations(),0,'native confirm is never used');assert.equal(p.requests.filter(r=>r.url.endsWith('/logout')).length,0);assert.equal(JSON.stringify(p.api.owner.readProfileState('coach1')),snapshot);
  activateLogout();await answerConfirmDialogAndSettle(p.d,'confirm');await tick();assert.equal(p.requests.filter(r=>r.url.endsWith('/logout')).length,1);assert.equal(JSON.stringify(p.api.owner.readProfileState('coach1')),snapshot);assert.equal(p.api.client.readSession().user.id,'c1');assert.equal(p.d.activeElement,bio);assert.equal(bio.selectionEnd,5);
  p.allowLogout();activateLogout();await answerConfirmDialogAndSettle(p.d,'confirm');await tick();assert.equal(p.cookie(),null);assert.equal(p.api.client.readBootstrap(),null);assert.equal(p.d.getElementById('coachBio'),null,'successful logout destroys/hides old private DOM before fresh navigation');
  const event=new p.w.Event('beforeunload',{cancelable:true});p.w.dispatchEvent(event);assert.equal(event.defaultPrevented,false,'app teardown removed old dirty beforeunload after already-confirmed logout');
  assert.deepEqual(p.errors,[]);
 }finally{p.api.client.destroy();p.dom.window.close();}
}
console.log('Actual role entries PASS: 3 signed cookies yield real anonymous backend-business public flags and empty owner through credentials omit; public read-only/no logout; coach real dirty guard cancels before request, failure retains raw/owner/selection, success tears down private DOM/beforeunload. Mock transport and transaction-memory, NO HTTP/SQLite/browser proof.');
