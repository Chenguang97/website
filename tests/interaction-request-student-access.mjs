import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { setup, now } from './product-domain-support/fixture.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
const bundle=(await build({stdin:{contents:`import {ready} from './js/student-entry.js'; export const boot=ready.then(async started=>({started,...await import('./js/student/app.js')}));`,resolveDir:path.resolve('.')},bundle:true,write:false,format:'iife',globalName:'requestAccessTest'})).outputFiles[0].text;
const html=fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
for(const origin of ['', 'http://localhost:4441', 'http://localhost:63342', 'javascript:alert(1)', 'https://foreign.example', 'http://u:p@localhost:4441', 'http://localhost:4441/?token=secret']) {
 const url=new URL('http://localhost:63342/website/student/index.html?access=full');if(origin)url.searchParams.set('requestServiceOrigin',origin);
 const dom=new JSDOM(html,{url:url.href,runScripts:'outside-only'});const w=dom.window;
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 let calls=0;installStaticServiceTransport(w);const transport=w.fetch;w.fetch=(...args)=>{calls++;return transport(...args);};
 w.eval(bundle);const api=await w.requestAccessTest.boot;assert(api.started.ok,JSON.stringify(api.started));const d=w.document;
 // Normal actual entry must expose these even though static demo has no service mount.
 assert(!d.querySelector('#studentRequestEntry').hidden);assert.equal(d.querySelector('#studentSpecialRequests').tagName,'SECTION');
 assert.equal(d.querySelector('#studentSpecialRequests').closest('[data-student-content]').id,'studentRequestsPanel');
 assert(!d.querySelector('#studentRequestHint').hidden,'Open Demo negotiations surface a hint above the calendar');
 d.querySelector('#studentRequestHint').click();assert(d.querySelector('#studentRequestsPanel').classList.contains('active'));assert.equal(d.activeElement,d.querySelector('[data-student-request-select].is-selected'),'Hint opens the requests tab and focuses the selected request');
 assert(!d.querySelector('#studentRequestEntry [data-action="new-student-request"]').hidden,'Approved local Demo now exposes the shared local-only request form');
 assert(!d.querySelector('#studentServiceRecords').hidden);assert.equal(d.querySelectorAll('[data-student-request-select]').length,4);assert(d.querySelector('#studentRequestLogin').hidden);
 // This link is produced by the actual entry mounting seam, not a manual test call.
 assert.equal(d.querySelector('#studentRequestServiceOrigin'),null,'No technical server configuration form in the student flow');
 const link=d.querySelector('#studentRequestServiceLink');
 const valid=origin==='http://localhost:4441';
 assert.equal(!link.hidden,valid,origin);
 if(valid)assert.equal(link.href,'http://localhost:4441/student/index.html');else assert.equal(link.getAttribute('href'),null);
 assert.equal(calls,1,'No probe/create/fake session or request made to configured origin');
 api.initializeStudentApp().destroy();w.close();
}
console.log('Student request static access PASS: actual63342 URL visible entry/nonfolded workspace; no fake send/auth, strict runtime loopback service link from actual entry mount; not a real HTTP/browser test.');

// Actual service mode without an actor offers same-service login, unlike static63342.
{
 const fixture=setup(), dom=new JSDOM(html,{url:'http://localhost:4441/student/index.html',runScripts:'outside-only'}),w=dom.window;
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const reply=data=>({status:200,ok:true,headers:{get:n=>n==='content-type'?'application/json':n==='x-product-service'?'1':null},text:async()=>JSON.stringify(data)});
 let posts=0;
 w.fetch=async(url,options={})=>{const route=new URL(url).pathname;if(route==='/api/auth/session')return reply({service:true,user:null,csrfToken:null});if(route==='/api/bootstrap')return reply(fixture.service.bootstrap(null,now));if(options.method==='POST')posts++;throw Error('Unexpected '+route);};
 w.eval(bundle);const api=await w.requestAccessTest.boot;assert(api.started.ok,JSON.stringify(api.started));const d=w.document;
 assert.equal(d.querySelector('#studentRequestAccess').hidden,false);
 assert.equal(d.querySelector('#studentRequestLogin').hidden,false);
 assert.equal(new URL(d.querySelector('#studentRequestLogin').href).origin,'http://localhost:4441');
 assert(d.querySelector('#studentRequestServiceLink').hidden);assert(d.querySelector('#studentRequestEntry [data-action="new-student-request"]').hidden);
 assert.equal(posts,0);api.initializeStudentApp().destroy();w.close();
}
console.log('Anonymous actual service access PASS: real same-service login only, visible workspace access, no pretend authenticated request.');
