import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { formatLocalWelcome, mountLocalWelcome } from '../js/ui/local-welcome.js';
import { studentWelcomeView } from '../js/student/welcome.js';
import { demoStudentIdentity } from '../js/core/demo-data.js';

for (const [hour,greeting] of [[0,'Good evening'],[4,'Good evening'],[5,'Good morning'],[11,'Good morning'],[12,'Good afternoon'],[17,'Good afternoon'],[18,'Good evening'],[23,'Good evening']]) {
  assert.equal(formatLocalWelcome('Current Name',hour),`${greeting}, Current Name!`);
  assert.equal(studentWelcomeView({service:true,user:{role:'student',name:'Current Name'},hour}).title,`${greeting}, Current Name!`);
}
assert.equal(studentWelcomeView({service:false,fullAccess:true,hour:6}).title,`Good morning, ${demoStudentIdentity.name}!`);
assert.equal(studentWelcomeView({service:false,fullAccess:false,hour:6}).title,'Good morning!','Public demo does not leak another identity');
assert.equal(studentWelcomeView({service:true,fullAccess:true,user:{role:'coach',name:'Foreign'},hour:6}).title,'Good morning!');
assert.equal(studentWelcomeView({service:true,user:{role:'student',name:'<script>bad()</script>'},hour:6}).title,'Good morning, <script>bad()</script>!');

const dom=new JSDOM('<h2></h2><input value="unsaved native text">');
try {
  const w=dom.window,d=w.document,h=d.querySelector('h2');let hour=6,name='Session Name',renders=0;
  const NativeDate=w.Date;w.Date=class extends NativeDate {getHours(){return hour;}};
  const timers=new Map();let serial=0;
  w.setInterval=(callback,delay)=>{assert.equal(delay,60000);timers.set(++serial,callback);return serial;};
  w.clearInterval=id=>timers.delete(id);
  Object.defineProperty(d,'visibilityState',{configurable:true,value:'visible'});
  const render=localHour=>{renders++;h.textContent=formatLocalWelcome(name,localHour);};
  const first=mountLocalWelcome(h,render);
  assert.equal(h.textContent,'Good morning, Session Name!');
  assert.equal(mountLocalWelcome(h,render),first);assert.equal(timers.size,1);assert.equal(renders,1);
  const stale=[...timers.values()][0];hour=12;stale();assert.equal(h.textContent,'Good afternoon, Session Name!');
  hour=18;w.dispatchEvent(new w.Event('focus'));assert.equal(h.textContent,'Good evening, Session Name!');
  name='Updated Session';hour=5;d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(h.textContent,'Good morning, Updated Session!');
  first.destroy();first.destroy();assert.equal(timers.size,0);
  const retiredRenders=renders;stale();first.refresh();w.dispatchEvent(new w.Event('focus'));d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(renders,retiredRenders,'Destroyed listeners and queued timer cannot write DOM');
  const next=mountLocalWelcome(h,render);assert.notEqual(next,first);assert.equal(timers.size,1);
  const before=renders;w.dispatchEvent(new w.Event('focus'));assert.equal(renders,before+1,'Remount owns exactly one focus callback');
  assert.equal(d.querySelector('input').value,'unsaved native text');next.destroy();
} finally {dom.window.close();}
for (const role of ['coach','student']) {
  const page=new JSDOM(fs.readFileSync(`${role}/index.html`,'utf8'));
  try {
    const d=page.window.document;
    assert.equal(d.querySelectorAll('[data-account-host]').length,1);
    assert.equal(d.querySelectorAll('.role-home-link').length,1);
    assert(d.querySelector('.role-home-link').closest(`.${role==='coach'?'coach-action-bar':'student-welcome-header'}`),'Role entry belongs to the welcome header, not a detached upper row');
    assert(!d.querySelector('[data-account-host]').contains(d.querySelector('.role-home-link')),'Role entry is independent from the account host');
    assert.equal(d.querySelector(`.${role}-welcome-mascot`).getAttribute('src'),'../assets/snowball-welcome.png');
    if (role === 'coach') {
      const group = d.querySelector('.coach-welcome-group');
      assert.equal(d.querySelector('.role-home-link').closest('nav').parentElement, group);
      assert.equal(d.querySelector('.coach-welcome-row').parentElement, group);
      assert(!group.contains(d.querySelector('[data-account-host]')), 'Account wrapping must not enlarge the role/greeting alignment owner');
      assert(!group.contains(d.querySelector('#coachPendingTrigger')));
    }
  } finally {page.window.close();}
}
console.log('Header welcome PASS: local greeting boundaries, actual session/demo identity and public isolation, idempotent minute/focus/visibility resources, stale callback rejection, rebuild once, unchanged native input and reachable independent account/role mounts. No browser geometry claim.');


const startupBundle=(await build({stdin:{resolveDir:process.cwd(),contents:`
  export {startServicePage} from './js/service/startup.js';
  export {createProductClient} from './js/service/client.js';
`},bundle:true,write:false,format:'iife',globalName:'headerEntry'})).outputFiles[0].text;
for (const explicitHost of [true,false]) {
  const page=new JSDOM(`<main><nav class="role-page-nav"><a class="role-home-link" href="/">角色入口</a></nav><h2>Current greeting</h2>${explicitHost?'<div data-account-host></div>':''}</main>`,{url:'https://header.test/student/index.html',runScripts:'outside-only',pretendToBeVisual:true});
  try {
    const w=page.window,d=w.document;w.eval(startupBundle);
    const user={id:'current-student',role:'student',status:'active',name:'Current Student',email:'current@test.local'};
    const reply=body=>({status:200,ok:true,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
    const client=w.headerEntry.createProductClient({origin:w.location.origin,fetchImpl:async url=>url.endsWith('/session')?reply({service:true,user,csrfToken:'csrf'}):reply({service:true,user,revision:1,data:{coachProfiles:{},slots:[],scheduling:{configs:{}},rinks:[],freestyleSessions:[],blockedExceptions:[],bookingRequests:[]}})});
    const result=await w.headerEntry.startServicePage({role:'student',client,documentRoot:d,locationRoot:w.location,initializeOwner:async()=>({ok:true}),load:async()=>({destroy(){}})});
    assert.equal(result.ok,true,JSON.stringify(result));
    const expected=d.querySelector(explicitHost?'[data-account-host]':'.role-page-nav');
    assert(expected.querySelector('[data-account-trigger]'),'An explicit host after the role nav wins; only absent hosts use the role-nav fallback');
    if (explicitHost) assert.equal(d.querySelector('.role-page-nav [data-account-trigger]'),null);
    w.dispatchEvent(new w.Event('pagehide'));
  } finally {page.window.close();}
}
console.log('Account mount PASS: actual startup prefers a later explicit host over an earlier role nav, with legacy fallback retained.');
