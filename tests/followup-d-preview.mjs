import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now } from './product-domain-support/fixture.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/coach-entry.js';export async function api(){return {view:await import('./js/coach/profile/render.js'),client:(await import('./js/service/runtime.js')).productClient,owner:await import('./js/core/state.js'),app:await import('./js/coach/app.js')}}`},bundle:true,write:false,format:'iife',globalName:'previewTest'})).outputFiles[0].text;
const html=fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
for(const scenario of [
 {url:'https://coach.test/coach/index.html',id:'local-coach'},
 {url:'https://coach.test/website/coach/index.html',id:'教练 /?&=+'},
 {url:'http://localhost:63342/website/coach/index.html',demo:true,id:'maya'},
 {url:'file:///workspace/website/coach/index.html',demo:true,id:'maya'},
]){
 const backend=setup();let actor=backend.store.findUserById('c1'),commands=0;
 if(!scenario.demo)backend.store.transaction(()=>{backend.store.updateUser('c1',{coachId:scenario.id});const snapshot=backend.store.readWorkspace();snapshot.data.coachProfiles[scenario.id]=snapshot.data.coachProfiles.coach1;delete snapshot.data.coachProfiles.coach1;backend.store.writeWorkspace({expectedRevision:snapshot.revision,data:snapshot.data});});
 actor=backend.store.findUserById('c1');const errors=[],vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(html,{url:scenario.url,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc}),w=dom.window,d=w.document;
 w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>true;
 const response=(body,status=200)=>({ok:status<400,status,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
 w.fetch=async(url,options={})=>{
  if(options.method&&options.method!=='GET')commands++;
  const path=new URL(url).pathname;
  if(scenario.demo)return response({error:'接口不存在。'},404);
  if(path==='/api/auth/session')return response({service:true,user:actor,csrfToken:'test-csrf'});
  if(path==='/api/bootstrap')return response(backend.service.bootstrap(actor,now));
  throw Error(`Unexpected transport ${path}`);
 };
 let api;
 try{
  w.eval(code);const started=await w.previewTest.ready;assert(started.ok,JSON.stringify(started));api=await w.previewTest.api();
  const link=d.getElementById('previewCoachProfile'),url=new URL(link.href);
  assert.equal(url.searchParams.get('coach'),scenario.id,'Preview must use the active coach identity, never the HTML maya fallback.');
  assert.equal(url.pathname,new URL('profile.html',scenario.url).pathname);assert.equal(link.getAttribute('href'),`profile.html?coach=${encodeURIComponent(scenario.id)}`);assert.equal(link.target,'_blank');assert.equal(link.title,'预览已保存版本');
  const before=backend.store.readWorkspace(),owner=JSON.stringify(api.owner.readProfileState(scenario.id));
  const bio=d.getElementById('coachBio');bio.value='Unsubmitted native profile';bio.focus();bio.setSelectionRange(2,5);
  api.view.renderCoachProfileIdentity({name:'Wrong display identity',id:'maya',coachId:'maya'});
  assert.equal(new URL(link.href).searchParams.get('coach'),scenario.id,'Editable/legacy profile identity cannot redirect the account preview.');assert.equal(bio.value,'Unsubmitted native profile');assert.equal(d.activeElement,bio);assert.equal(bio.selectionEnd,5);assert.equal(JSON.stringify(api.owner.readProfileState(scenario.id)),owner);assert.deepEqual(backend.store.readWorkspace(),before);
  let clicked;link.addEventListener('click',event=>{clicked=link.href;event.preventDefault();},{once:true});link.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true}));assert.equal(new URL(clicked).searchParams.get('coach'),scenario.id);
  const app=api.app.initializeCoachApp();app.destroy();api.app.initializeCoachApp();assert.equal(new URL(link.href).searchParams.get('coach'),scenario.id);
  if(!scenario.demo){
   actor={...backend.store.findUserById('s1'),coachId:'foreign-coach'};await api.client.getSession();api.view.renderCoachProfileIdentity({name:'Legacy'});assert.equal(link.hasAttribute('href'),false,'Foreign role must not reuse an old coach destination.');assert.equal(link.getAttribute('aria-disabled'),'true');
   actor={...backend.store.findUserById('c1'),coachId:undefined};await api.client.getSession();api.view.renderCoachProfileIdentity({});assert.equal(link.hasAttribute('href'),false,'Unknown coach identity must not invent maya.');
   actor=backend.store.findUserById('c1');await api.client.getSession();api.view.renderCoachProfileIdentity({});assert.equal(new URL(link.href).searchParams.get('coach'),scenario.id);assert.equal(link.hasAttribute('aria-disabled'),false);
  }
  assert.equal(commands,0);assert.deepEqual(errors,[]);
 }finally{api?.app.initializeCoachApp().destroy();w.close();}
}
// Account-only label/value layout; this is not a physical viewport claim.
{
 const dom=new JSDOM(html),d=dom.window.document,style=d.createElement('style');style.textContent=fs.readFileSync('css/account-sections.css','utf8');d.head.append(style);
 const box=d.querySelector('.account-private-section .account-value');const value=box.querySelector('[data-coach-login-email]');value.hidden=false;value.textContent='coach@icecoach.test';
 const computed=dom.window.getComputedStyle(box);assert.equal(computed.display,'grid');assert.equal(computed.gap,'5px');assert.equal(box.children.length,2);assert.equal(value.textContent,'coach@icecoach.test');dom.window.close();
}
console.log('Preview identity PASS: actual entry/module, real coach, mounted prefix, encoded ID, demo/file, profile alias isolation, raw/focus/owner preservation, click intent/remount, foreign/missing identity and email key/value gap. Mock transport/memory business + jsdom; no browser/TCP claim.');
