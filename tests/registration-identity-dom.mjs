import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now, profile } from './product-domain-support/fixture.mjs';
const tick=()=>new Promise(done=>setTimeout(done,0));
const packet=(body,status=200)=>({status,ok:status<400,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
async function page(role){
 const b=setup({studentProfiles:{s1:{version:1,contact:{name:'Legacy Contact',phone:'old-phone',unknown:'keep'},unknown:{keep:true}}},coachProfiles:{coach1:{...profile('Legacy Coach Display'),email:'legacy-private@test.local'},coach2:profile('Other')}});
 b.command('s1','book',{slotId:'open1',lessonId:'l30',start:'10:00',location:'A'});const bookingBytes=JSON.stringify(b.store.readWorkspace().data.slots),auth=JSON.stringify(b.store.listUsers());const requests=[],errors=[];let wait=null;
 const code=buildSync({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/${role}-entry.js';export async function api(){return {owner:await import('./js/core/state.js'),profile:await import('./js/coach/profile/save-controller.js'),commands:(await import('./js/student/remote-actions.js')).studentCommands,operations:await import('./js/service/operations.js')};}`},bundle:true,write:false,format:'iife',globalName:'identityDom'}).outputFiles[0].text;
 const vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(fs.readFileSync(role+'/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://identity.test/'+role+'/index.html',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  const Native=w.Date;w.Date=class extends Native{constructor(...args){super(...(args.length?args:[now]));}static now(){return +now;}};
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>true;
  w.fetch=async(url,opts)=>{const path=new URL(url).pathname,user=b.store.findUserById(role==='student'?'s1':'c1');
   if(path==='/api/auth/session')return packet({service:true,user,csrfToken:'csrf'});
   if(path==='/api/bootstrap')return packet(b.service.bootstrap(user,now));
   if(path==='/api/availability')return packet(b.service.queryAvailability(user,Object.fromEntries(new URL(url).searchParams),now));
   if(path==='/api/commands'){const command=JSON.parse(opts.body);requests.push(command);if(wait){const held=wait;wait=null;await held;}
    try{return packet(b.service.execute(user,command,now));}catch(error){return packet({ok:false,code:error.code,message:error.message},error.status||500);}}
   throw Error(path);
  };
 }});dom.window.eval(code);const ready=await dom.window.identityDom.ready;assert.equal(ready.ok,true,JSON.stringify(ready));const api=await dom.window.identityDom.api();return {dom,w:dom.window,d:dom.window.document,b,api,requests,errors,bookingBytes,auth,hold(){let release;wait=new Promise(done=>{release=done;});return release;}};
}
{
 const p=await page('student');try {
  const {d,w,api}=p,name=d.getElementById('studentAccountName'),email=d.getElementById('studentAccountEmail'),phone=d.getElementById('studentAccountPhone'),form=d.getElementById('studentAccountForm');
  assert.equal(name.tagName,'OUTPUT');assert.equal(email.tagName,'OUTPUT');assert.equal(name.value,'One');assert.equal(email.value,'one@test.local');assert.equal(name.hasAttribute('data-student-profile'),false);assert.equal(d.getElementById('studentIdentityNote'),null);
  const originalMessage=d.getElementById('studentAccountMessage').textContent;
  name.value='Forged';name.dataset.studentProfile='contact.name';name.dispatchEvent(new w.Event('input',{bubbles:true}));email.value='forged@test.local';email.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(d.getElementById('studentAccountMessage').textContent,originalMessage,'display identity has no edit feedback or draft binding');
  const fake=d.createElement('input');fake.dataset.studentProfile='contact.name';fake.value='Injected';form.append(fake);fake.dispatchEvent(new w.Event('input',{bubbles:true}));
  phone.value='555-1234';phone.dispatchEvent(new w.Event('input',{bubbles:true}));const release=p.hold();form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(p.requests.length,1);assert.deepEqual(p.requests[0].payload.patch,{contact:{phone:'555-1234'}});
  phone.value='555-later';phone.dispatchEvent(new w.Event('input',{bubbles:true}));release();for(let i=0;i<8&&api.commands.read().busy;i++)await tick();
  assert.equal(p.b.store.readWorkspace().data.studentProfiles.s1.contact.phone,'555-1234');assert.equal(p.b.store.readWorkspace().data.studentProfiles.s1.contact.name,'Legacy Contact');assert.equal(phone.value,'555-later');assert.equal(name.value,'One');assert.equal(email.value,'one@test.local');
  assert.equal(JSON.stringify(p.b.store.listUsers()),p.auth);assert.equal(JSON.stringify(p.b.store.readWorkspace().data.slots),p.bookingBytes);assert.deepEqual(p.errors,[]);
 }finally{p.w.close();}
}
{
 const p=await page('coach');try {
  const {d,w,api}=p;assert.equal(d.getElementById('coachProfileName').textContent,'Real Coach');const email=d.querySelector('[data-coach-login-email]');assert.equal(email.textContent,'coach@test.local');
  d.getElementById('coachProfileName').textContent='Forged';email.textContent='forged@test.local';const bio=d.getElementById('coachBio');bio.value='Other editable profile';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
  const result=await api.profile.saveCoachProfile({preventDefault(){}});assert.equal(result.ok,true);assert.equal(result.applied,true);assert.equal(Object.hasOwn(p.requests[0].payload.profile,'name'),false);assert.equal(Object.hasOwn(p.requests[0].payload.profile,'email'),false);
  assert.equal(d.getElementById('coachProfileName').textContent,'Real Coach');assert.equal(email.textContent,'coach@test.local');assert.equal(p.b.store.readWorkspace().data.coachProfiles.coach1.name,'Legacy Coach Display');assert.equal(p.b.store.readWorkspace().data.coachProfiles.coach1.email,'legacy-private@test.local');assert.equal(p.b.store.readWorkspace().data.coachProfiles.coach1.bio,'Other editable profile');assert.equal(api.owner.readProfileState('coach1').dirty,false);
  assert.equal(JSON.stringify(p.b.store.listUsers()),p.auth);assert.equal(JSON.stringify(p.b.store.readWorkspace().data.slots),p.bookingBytes);assert.deepEqual(p.errors,[]);
 }finally{p.w.close();}
}
console.log('Registration identity DOM PASS: actual lazy role entries/client/owner/business API mock transport; auth-derived text-only identity, forged DOM ignored, other fields and later edits save correctly, legacy/private names/email/unknown preserved, coach ack clean, users and existing bookings byte unchanged. NO browser/TCP proof.');
