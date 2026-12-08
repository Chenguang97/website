import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';
const code=buildSync({stdin:{resolveDir:process.cwd(),contents:`export {initializeAuthPage} from './js/service/auth-page.js';export {startServicePage} from './js/service/startup.js';export {createProductClient} from './js/service/client.js';`},bundle:true,write:false,format:'iife',globalName:'roleTest'}).outputFiles[0].text;
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const user=role=>({id:role+'-account',role,status:'active',coachId:role==='coach'?'c1':null,name:'Actual '+role,email:role+'@test.local'});
const data={coachProfiles:{c1:{name:'Actual coach',servedRinks:[],lessonOptions:[],rate:''}},slots:[],scheduling:{configs:{}},blockedExceptions:[],bookingRequests:[],rinks:[],freestyleSessions:[]};
const response=(body,status=200)=>({status,ok:status<400,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
async function auth(entryRole,{signed=null,target='student',legacy=false}={}) {
 const d=new JSDOM(fs.readFileSync(entryRole+'/login/index.html','utf8'),{url:'https://roles.test/website/'+entryRole+'/login/index.html?coach=c1&next=%2F%2Fevil.test',runScripts:'outside-only'});
 const w=d.window;w.eval(code);let cookie=signed?user(signed):null,failLogout=true;const calls=[],nav=[];
 const c=w.roleTest.createProductClient({origin:w.location.origin,fetchImpl:async(url,opts)=>{
  calls.push({url,opts});if(url.endsWith('/session'))return response({service:true,user:cookie,csrfToken:cookie?'csrf':null});
  if(url.endsWith('/logout')){if(failLogout)return response({code:'unavailable',message:'logout failed'},503);cookie=null;return response({service:true,user:null,csrfToken:null});}
  const value=JSON.parse(opts.body);if(value.password!=='CorrectPassword2026!')return response({code:'invalid-credentials',message:'邮箱或密码不正确。'},401);
  assert.equal(value.entryRole,entryRole);
  if(entryRole!==target&&!legacy)return response({code:'role-mismatch',message:'wrong entry',details:{role:target}},409);
  cookie=user(target);return response({service:true,user:cookie,csrfToken:'csrf'});
 }});
 const controller=w.roleTest.initializeAuthPage({role:entryRole,client:c,documentRoot:w.document,locationRoot:w.location,navigate:x=>nav.push(x)});await controller.ready;
 return {d,w,c,calls,nav,controller,allowLogout(){failLogout=false;},cookie:()=>cookie};
}
for(const entry of ['student','coach','admin']) for(const target of ['student','coach','admin']) {
 const p=await auth(entry,{target});const d=p.w.document;
 try {
  const f=d.querySelector('[data-auth-form]');f.elements.email.value='unverified@example.test';f.elements.password.value='wrong';
  f.dispatchEvent(new p.w.Event('submit',{cancelable:true}));await tick();assert.match(d.querySelector('[data-auth-message]').textContent,/邮箱或密码/);assert.equal(d.querySelector('[data-auth-role-link]').hidden,true);
  f.elements.password.value='CorrectPassword2026!';f.dispatchEvent(new p.w.Event('submit',{cancelable:true}));await tick();await tick();
  if(entry===target)assert.match(p.nav[0],new RegExp('/'+target+'/index.html'));
  else {
   assert.equal(p.nav.length,0);assert.equal(p.cookie(),null);const link=d.querySelector('[data-auth-role-link]');
   assert.match(d.querySelector('[data-auth-message]').textContent,/这是/);
   assert.equal(link.hidden,target==='admin');if(target==='admin')assert.equal(d.querySelectorAll('a[href*="admin"]').length,0);
   else assert.match(link.href,new RegExp('/'+target+'/login/'));
  }
 } finally {p.controller.destroy();p.c.destroy();p.d.window.close();}
}
for(const entry of ['student','coach','admin']) for(const signed of ['student','coach','admin']) {
 const p=await auth(entry,{signed});const d=p.w.document;
 try {
  assert.equal(p.nav.length,0);assert.equal(d.querySelector('[data-auth-submit]').disabled,true);
  for(const [key,value]of [['name','Actual '+signed],['email',signed+'@test.local'],['role',{student:'学生',coach:'教练',admin:'管理员'}[signed]]])assert.equal(d.querySelector(`[data-auth-identity-field="${key}"]`).textContent,value);
  const n=p.calls.length;d.querySelector('form').dispatchEvent(new p.w.Event('submit',{cancelable:true}));await tick();assert.equal(p.calls.length,n);
  d.querySelector('[data-auth-continue]').click();assert.match(p.nav[0],new RegExp('/'+signed+'/index.html'));p.nav.length=0;
  d.querySelector('[data-auth-logout]').click();await tick();assert.equal(p.nav.length,0);assert.equal(p.c.readSession().user.role,signed);assert.match(d.querySelector('[data-auth-message]').textContent,/logout failed/);
  p.allowLogout();d.querySelector('[data-auth-logout]').click();await tick();assert.equal(p.c.readSession().user,null);assert.equal(p.nav.at(-1),'/website/'+entry+'/login/index.html?coach=c1');
 } finally {p.controller.destroy();p.c.destroy();p.d.window.close();}
}
{
 const p=await auth('student',{target:'admin',legacy:true});const d=p.w.document;
 try {const f=d.querySelector('form');f.elements.email.value='x@test.local';f.elements.password.value='CorrectPassword2026!';f.dispatchEvent(new p.w.Event('submit',{cancelable:true}));await tick();await tick();assert.equal(p.nav.length,0);assert.match(d.querySelector('[data-auth-message]').textContent,/服务已建立其他角色会话/);assert.equal(d.querySelector('[data-auth-submit]').disabled,true);assert.equal(d.querySelector('[data-auth-identity-field="role"]').textContent,'管理员');assert.equal(d.querySelectorAll('a[href*="admin"]').length,0);
 p.w.dispatchEvent(new p.w.PageTransitionEvent('pagehide',{persisted:true}));assert.equal(f.style.display,'none');assert.equal(f.elements.password.value,'');assert.equal(d.querySelector('[data-auth-identity]').textContent,'');p.w.dispatchEvent(new p.w.PageTransitionEvent('pageshow',{persisted:true}));assert.match(p.nav.at(-1),/student\/login/);
 } finally {p.controller.destroy();p.c.destroy();p.d.window.close();}
}
for(const matching of [true,false]) {
 const dom=new JSDOM('<header class="header-actions"></header><main><input id="private" value="private draft"><p>PRIVATE ACCOUNT DATA</p></main>',{url:'https://roles.test/website/coach/index.html',runScripts:'outside-only'}),w=dom.window;w.eval(code);
 let cookie=user(matching?'coach':'student'),logout=0,fail=true,confirmed=false,destroy=0,loads=0,initializes=0,reloads=0;const nav=[];
 const c=w.roleTest.createProductClient({origin:w.location.origin,fetchImpl:async(url)=>{
  if(url.endsWith('/session'))return response({service:true,user:cookie,csrfToken:'csrf'});
  if(url.endsWith('/logout')){logout++;if(fail)return response({message:'logout failure',code:'unavailable'},503);cookie=null;return response({service:true,user:null,csrfToken:null});}
  return response({service:true,user:cookie,revision:1,data});
 }});
 const loc={origin:w.location.origin,href:w.location.href,pathname:w.location.pathname,search:'',assign:p=>nav.push(p),replace:p=>nav.push(p),reload:()=>{reloads++;}};
 try {
  const result=await w.roleTest.startServicePage({role:'coach',client:c,documentRoot:w.document,locationRoot:loc,initializeOwner:async()=>{initializes++;return {ok:true};},load:async()=>{loads++;return {destroy(){destroy++;},beforeLogout(){return confirmed;}};}});
  const button=w.document.querySelector('[data-auth-logout]');assert(button);
  if(matching){
   const activateLogout=()=>{if(w.document.querySelector('[data-account-panel]').hidden)w.document.querySelector('[data-account-trigger]').click();button.click();};
   assert.equal(loads,1);assert.equal(initializes,1);assert.equal(button.textContent,'退出登录');assert(w.document.querySelector('[data-account-control]'));assert.equal(w.document.querySelector('[data-account-panel]').hidden,true);assert.equal(w.document.querySelector('[data-auth-identity-field="role"]').textContent,'教练');assert.equal(w.document.querySelector('[data-auth-switch-message]').hidden,true);
   const input=w.document.getElementById('private');input.value='later native';input.focus();input.setSelectionRange(2,5);
   activateLogout();await tick();assert.equal(logout,0);assert.equal(destroy,0);assert.equal(input.value,'later native');
   confirmed=true;activateLogout();await tick();assert.equal(logout,1);assert.equal(destroy,0);assert.equal(input.value,'later native');assert.equal(w.document.activeElement,input);assert.equal(input.selectionEnd,5);assert.equal(c.readSession().user.role,'coach');assert.equal(nav.length,0);assert.equal(w.document.querySelector('[data-auth-switch-message]').hidden,false);
   fail=false;activateLogout();await tick();assert.equal(logout,2);assert.equal(destroy,1);assert.equal(w.document.getElementById('private'),null);assert.equal(w.document.body.textContent.includes('PRIVATE ACCOUNT DATA'),false);assert.equal(c.readBootstrap(),null);assert.equal(nav[0],'/website/coach/login/index.html');
  } else {
   assert.equal(result.code,'role');assert.equal(loads,0);assert.equal(initializes,0);assert.equal(nav.length,0);assert.equal(w.document.querySelector('[data-auth-identity-field="role"]').textContent,'学生');
   w.document.querySelector('[data-auth-continue]').click();assert.equal(nav[0],'/website/student/index.html');
  }
 }finally{c.destroy();w.close();}
}
for(const file of ['index.html','student/index.html','student/login/index.html','coach/login/index.html','coach/profile.html'])assert.equal(/href\s*=\s*["'][^"']*admin\//i.test(fs.readFileSync(file,'utf8')),false,file+' no public admin URL');
assert.match(fs.readFileSync('student/login/index.html','utf8'),/href="\.\.\/index.html\?view=public"/);
console.log('Role entrance pages PASS: 9 credential/entry and 9 existing-identity combinations, explicit dashboard/switch and logout failure, truthful legacy response, auth BFCache, matching workbench compact logout, pre-logout guard cancellation/failure/destroy, wrong-role no app/init/redirect, public nav. jsdom+mock transport only.');

{
 const dom=new JSDOM('<main>PRIVATE BF-CACHE CANARY</main>',{url:'https://roles.test/student/index.html',runScripts:'outside-only'});const w=dom.window;w.eval(code);
 let calls=0,destroyed=0,reloads=0;const c=w.roleTest.createProductClient({origin:w.location.origin,fetchImpl:async url=>{calls++;return url.endsWith('/session')?response({service:true,user:user('student'),csrfToken:'csrf'}):response({service:true,user:user('student'),revision:1,data});}});
 try {
  await w.roleTest.startServicePage({role:'student',client:c,documentRoot:w.document,locationRoot:{pathname:'/student/index.html',origin:w.location.origin,href:w.location.href,search:'',reload(){reloads++;}},initializeOwner:async()=>({ok:true}),load:async()=>({destroy(){destroyed++;}})});
  const count=calls;w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}));assert.equal(c.readBootstrap(),null);assert.equal(w.document.body.textContent.includes('PRIVATE BF-CACHE CANARY'),false);assert.equal(destroyed,1);assert.equal(calls,count,'retiring cached page does not log out cookie');
  w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}));assert.equal(reloads,1);assert.equal(destroyed,1);
 }finally{c.destroy();w.close();}
}
