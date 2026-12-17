import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
import { freshStudentExperience, setup } from './fixtures/student-experience.mjs';
const profileKey='ice-skating-coach-profiles-v2';
const source=(await build({stdin:{contents:`import {ready} from './js/student-entry.js'; export const boot=ready.then(async started=>({started,...await import('./js/student/app.js'),...await import('./js/core/state.js'),...await import('./js/student/demo-requests.js')}));`,resolveDir:path.resolve('.')},bundle:true,write:false,format:'iife',globalName:'catalogTest'})).outputFiles[0].text;
const html=fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
async function local(stored={},search='?access=full'){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!e.message.includes('Could not parse CSS'))errors.push(e.message);});
 const dom=new JSDOM(html,{url:'http://localhost:63342/website/student/index.html'+search,runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true});const w=dom.window;
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 installStaticServiceTransport(w);for(const [key,value]of Object.entries(stored))w.localStorage.setItem(key,value);
 const writes=[],original=w.Storage.prototype.setItem;w.Storage.prototype.setItem=function(key,value){writes.push(key);return original.call(this,key,value);};
 w.eval(source);const api=await w.catalogTest.boot;assert(api.started.ok,JSON.stringify(api.started));
 return {w,api,writes,$:s=>{const el=w.document.querySelector(s);assert(el,s);return el;},dump:()=>Object.fromEntries(Object.keys(w.localStorage).map(key=>[key,w.localStorage.getItem(key)])),close(){try{api.initializeStudentApp().destroy();assert.deepEqual(errors,[]);}finally{w.close();}}};
}
let stored;
const initial=await local();try{
 initial.$('#studentRequestEntry [data-action="new-student-request"]').click();
 assert.deepEqual([...initial.$('#studentRequestCoach').options].filter(o=>o.value).map(o=>[o.value,o.textContent]),[['maya','Maya Chen'],['alex','Alex Rivera'],['sam','Sam Patel']]);stored=initial.dump();stored[profileKey]=JSON.stringify(Object.fromEntries(['maya','alex','sam'].map(id=>[id,initial.api.readProfileState(id).saved])));
}finally{initial.close();}
const profiles=JSON.parse(stored[profileKey]);profiles.maya.name='Historical saved coach name';profiles.maya.email='historical-identity@example.test';profiles['unknown-id']={...profiles.maya,name:'Unlisted saved identity',coachId:'unknown-id'};stored[profileKey]=JSON.stringify(profiles);
const historical=await local(stored);try{
 const {$,api,w}=historical;const before=w.localStorage.getItem(profileKey),writes=historical.writes.length;
 $('#studentRequestEntry [data-action="new-student-request"]').click();
 assert.equal([...$('#studentRequestCoach').options].find(o=>o.value==='maya').textContent,'Historical saved coach name','Saved name wins over same-ID demo catalog fallback');
 assert(![...$('#studentRequestCoach').options].some(o=>o.value==='unknown-id'),'Unlisted IDs cannot silently acquire an existing coach identity');
 const beforeRequests=JSON.stringify(api.readScheduleState().bookingRequests),receipt=await api.createDemoRequestTransport()('create-request',{coachId:'unknown-id',proposal:{}});
 assert.equal(receipt.ok,false);assert.equal(JSON.stringify(api.readScheduleState().bookingRequests),beforeRequests);
 assert.equal(w.localStorage.getItem(profileKey),before);assert.equal(historical.writes.slice(writes).filter(key=>key===profileKey).length,0,'Read-only mapping never persists profile/name/email');
 assert.equal(api.readProfileState('maya').saved.name,'Historical saved coach name');assert.equal(api.readProfileState('maya').saved.email,'historical-identity@example.test');
}finally{historical.close();}
const publicPage=await local(stored,'?access=full&view=public');try{
 assert(publicPage.$('#studentRequestEntry [data-action="new-student-request"]').hidden);assert.equal(publicPage.w.document.querySelectorAll('[data-student-request-select]').length,0);assert.equal(publicPage.$('#studentRequestCoach').options.length,0);
}finally{publicPage.close();}
const fixture=setup();fixture.store.transaction(()=>{const current=fixture.store.readWorkspace();current.data.coachProfiles.coach1.name='Real service saved coach';current.data.coachProfiles.coach2.name='Second real service coach';fixture.store.writeWorkspace({expectedRevision:current.revision,data:current.data});});
const service=await freshStudentExperience({fixture});try{
 service.$('#studentRequestEntry [data-action="new-student-request"]').click();
 assert.deepEqual([...service.$('#studentRequestCoach').options].filter(o=>o.value).map(o=>[o.value,o.textContent]),[['coach1','Real service saved coach'],['coach2','Second real service coach']]);
 assert.equal(service.doc.querySelectorAll('[data-student-request-select]').length,0,'Service never mounts local demo requests');assert.equal(service.$('#studentRequestAccess').hidden,true);assert.equal(service.posts.length,0);
 assert(!Object.keys(service.w.localStorage).some(key=>key.includes('coach-profiles')||key.includes('booking-slots')));
}finally{service.close();}
console.log('Demo coach catalog PASS: same-ID local fallback names, saved name/email preserved without writes, unknown ID rejected rather than aliased, public isolation and real service names/actor path untouched. jsdom/injected transport only.');
