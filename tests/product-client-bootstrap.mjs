import { buildSync } from 'esbuild';
import assert from 'node:assert/strict';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM } from 'jsdom';
const source = `export {coaches,rinks,studentHasFullAccess} from './js/core/config.js'; export {productClient} from './js/service/runtime.js'; import {startServicePage} from './js/service/startup.js';
let owner = null; export const readLoaded = () => owner;
export const start = (role,locationRoot) => startServicePage({role,locationRoot,load:async()=>{ owner = await import('./js/core/state.js'); }});`;
const bundle = (await build({ stdin: { contents: source, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'serviceBootstrapTest' })).outputFiles[0].text;
const empty = { schemaVersion: 1, coachProfiles: {}, slots: [], scheduling: { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [] }, blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [] };
const user = { id: 'real-student', role: 'student', status: 'active', name: 'User', email: 'user@test', coachId: null };
const response = (data,status=200) => ({status,ok:status>=200&&status<300,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(data)});
for (const mode of ['service','anonymous','network','server-error','incomplete','coach-missing','coach-pending','unauth-coach']) {
  const dom = new JSDOM('<main><button>Role controls</button></main>', { url:'https://bootstrap.test/student/index.html?access=full',runScripts:'outside-only' });
  const w=dom.window; let touches=0; const redirects=[];let reloads=0; const stored=new Map([['old-browser-data','untouched']]);
  Object.defineProperty(w,'localStorage',{value:{getItem(){touches++;throw Error('No service reads');},setItem(){touches++;throw Error('No service writes');},removeItem(){touches++;throw Error();}}});
  let selectedUser=['anonymous','unauth-coach'].includes(mode)?null: mode.startsWith('coach')?{...user,role:'coach',coachId:'new-coach',status:mode==='coach-pending'?'pending':'active'}:user;
  w.fetch=async url=>{
    assert.equal(w.serviceBootstrapTest.readLoaded(),null,'no owner/app before async source resolution');
    if(mode==='network')throw Error('offline');
    if(mode==='server-error')return response({code:'unavailable',message:'backend unavailable'},500);
    if(new URL(url).pathname==='/api/auth/session')return response({service:true,user:selectedUser,csrfToken:selectedUser?'csrf':null});
    return response({service:true,user:selectedUser,revision:0,data:mode==='incomplete'?null:mode==='coach-pending'?{...empty,coachProfiles:{'new-coach':{id:'new-coach',name:'Actual',servedRinks:[],lessonOptions:[],rate:''}}}:empty,capabilities:{email:false}});
  };
  w.eval(bundle);
  const locationRoot={origin:w.location.origin,pathname:mode.includes('coach')?'/coach/index.html':w.location.pathname,search:w.location.search,replace:path=>redirects.push(path),reload:()=>{reloads++;}};
  try{
    const result=await w.serviceBootstrapTest.start(mode.includes('coach')?'coach':'student',locationRoot);
    if(['service','anonymous','coach-pending'].includes(mode)){
      assert.equal(result.ok,true);if(mode!=='coach-pending'){assert.equal(w.serviceBootstrapTest.coaches.length,0);assert.equal(w.serviceBootstrapTest.rinks.length,0);}if(mode==='anonymous')assert.equal(w.serviceBootstrapTest.studentHasFullAccess,false);const owner=w.serviceBootstrapTest.readLoaded();assert.deepEqual(JSON.parse(JSON.stringify(owner.readScheduleState().slots)),[]);if(mode!=='coach-pending')assert.deepEqual(JSON.parse(JSON.stringify(owner.readScheduleState().coachProfiles)),{});else assert.match(w.document.body.textContent,/申请待审核/);assert.equal(owner.readProfileState('maya').saved.unavailable,true);assert.equal(owner.fixture.availabilityLesson('maya'),null);assert.equal(w.document.querySelector('main').hidden,false);w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}));assert.equal(reloads,1);assert.equal(w.document.body.textContent.includes('Role controls'),false,'BFCache retirement removes old private DOM');assert.equal(w.serviceBootstrapTest.productClient.readBootstrap(),null);
    }else{assert.equal(w.serviceBootstrapTest.readLoaded(),null);assert.equal(w.document.querySelector('main').hidden,true);if(mode==='coach-pending')assert.match(w.document.body.textContent,/等待管理员审核/);if(mode==='unauth-coach')assert.match(redirects[0],/^\/coach\/login/);}
    assert.equal(touches,0);assert.equal(stored.get('old-browser-data'),'untouched');
  }finally{w.serviceBootstrapTest.productClient.destroy();w.close();}
}
console.log('Product client bootstrap PASS (jsdom/mock transport, IIFE): gate precedes owner evaluation; service/anonymous empty data, no query auth/demo/bookings/browser touches, error/retry and pending/missing-profile/auth redirects.');

// Actual public entry, arbitrary service coach id and /website mount; no fake profile fallback.
{
 const html = (await import('node:fs')).readFileSync('coach/profile.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
 const publicBundle=buildSync({stdin:{contents:"export {ready} from './js/public-profile.js';export {coaches} from './js/core/config.js';",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'publicServiceEntry'}).outputFiles[0].text;
 const dom=new JSDOM(html,{url:'https://public.test/website/coach/profile.html?coach=coach-new',runScripts:'outside-only'}),w=dom.window;
 let touches=0;Object.defineProperty(w,'localStorage',{value:{getItem(){touches++;throw Error();},setItem(){touches++;throw Error();},removeItem(){touches++;throw Error();}}});
 w.fetch=async url=>new URL(url).pathname==='/api/auth/session'?response({service:true,user:null,csrfToken:null}):response({service:true,profile:{id:'coach-new',name:'Actual public coach',bio:'Actual bio',servedRinks:['Actual rink'],lessonOptions:[{id:'actual-lesson',name:'Actual lesson',duration:30,price:80}],teachingDisciplines:[],specialties:[],selectedCustomSpecialties:[],photoUrl:''}});
 try{w.eval(publicBundle);await w.publicServiceEntry.ready;assert.equal(w.publicServiceEntry.coaches[0].id,'coach-new');assert.equal(w.document.getElementById('coachName').textContent,'Actual public coach');const book=new URL(w.document.getElementById('bookCoach').href);assert.equal(book.pathname,'/website/student/index.html');assert.equal(book.searchParams.get('coach'),'coach-new');assert.equal(book.searchParams.has('access'),false);assert.equal(touches,0);assert.equal(w.document.getElementById('profileLayout').hidden,false);}finally{w.close();}
}
