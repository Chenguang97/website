import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now, date } from '../product-domain-support/fixture.mjs';
const json=(body,status=200)=>({status,ok:status<400,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
// Cache only immutable bundle text, never evaluated modules, DOM or backend state.
// Each page evaluates it again in its own window, including simultaneous pages.
const bundles=new Map();
function bundle(mode) {
 if(bundles.has(mode))return bundles.get(mode);
 const code=buildSync({stdin:{resolveDir:process.cwd(),contents:`
 import { startServicePage } from './js/service/startup.js';
 import { productClient } from './js/service/runtime.js';
 let port, account, scope;
 export const navigation=[];
 export const ready=startServicePage({role:'student',locationRoot:{origin:location.origin,pathname:location.pathname,href:location.href,search:location.search,assign:p=>navigation.push(p),replace:p=>navigation.push(p),reload(){}},load:async()=>{
   scope=(await import('./js/ui/control-lifecycle.js')).createControlScope();
   if(${JSON.stringify(mode)}==='account') account=(await import('./js/student/account.js')).mountStudentAccount(scope);
   else {port=(await import('./js/student/service-app.js')).mountStudentService(scope,{renderPage(){},renderSlots(){}});port.projected();}
   return {destroy:()=>scope.destroy(),beforeLogout:()=>port?.beforeLogout()??true};
 }});
 export async function api(){return {port,account,scope,client:productClient,owner:await import('./js/core/state.js')};}
 `},bundle:true,write:false,format:'iife',globalName:'accountTest'}).outputFiles[0].text;
 bundles.set(mode,code);return code;
}
export async function page(mode='service') {
 const code=bundle(mode);
 const backend=setup();backend.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:60}});
 let cookie=backend.store.findUserById('s1'),allow=false,failure=true,confirmations=0;
 const requests=[],errors=[];const vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM(fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://account.test/website/student/index.html?coach=coach1',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  const Native=w.Date;w.Date=class extends Native{constructor(...args){super(...(args.length?args:[now]));}static now(){return +now;}};
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>{confirmations++;return allow;};
  w.fetch=async(url,opts)=>{requests.push({url,opts});const u=new URL(url);
   if(u.pathname==='/api/auth/session')return json({service:true,user:cookie,csrfToken:cookie?'csrf':null});
   if(u.pathname==='/api/bootstrap')return json(backend.service.bootstrap(cookie,now));
   if(u.pathname==='/api/availability')return json(backend.service.queryAvailability(cookie,Object.fromEntries(u.searchParams),now));
   if(u.pathname==='/api/auth/logout'){if(failure)return json({code:'unavailable',message:'Logout unavailable'},503);cookie=null;return json({service:true,user:null,csrfToken:null});}
   throw Error('Unexpected '+u.pathname);
  };
 }});
 dom.window.eval(code);const result=await dom.window.accountTest.ready;if(!result.ok)throw Error(JSON.stringify(result));const api=await dom.window.accountTest.api();
 return {dom,w:dom.window,d:dom.window.document,api,backend,requests,navigation:dom.window.accountTest.navigation,errors,allow(){allow=true;},succeed(){failure=false;},confirmations:()=>confirmations,cookie:()=>cookie};
}
export const tick=()=>new Promise(done=>setTimeout(done,0));
