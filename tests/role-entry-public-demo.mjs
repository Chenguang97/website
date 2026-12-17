import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { serializeSlots } from '../js/domain/schedule-codec.mjs';
const code=buildSync({stdin:{resolveDir:process.cwd(),contents:`export {ready} from './js/student-entry.js';export {studentHasFullAccess} from './js/core/config.js';export {productClient} from './js/service/runtime.js';`},bundle:true,write:false,format:'iife',globalName:'publicDemoTest'}).outputFiles[0].text;
const key='ice-skating-coach-booking-slots-v12';
const stored=serializeSlots([{id:'local-private',coachId:'maya',date:'2035-01-08',start:'10:00',end:'10:30',location:'Zoom',booked:true,lessonName:'Local private lesson',lessonPrice:125.25,student:{name:'LOCAL-PRIVATE-CANARY',email:'private@test.local'},unknown:{keep:true}}]);
for(const file of [false,true]) for(const publicView of [true,false]){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));let calls=0;
 const dom=new JSDOM(fs.readFileSync('student/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:(file?'file:///Users/test/website':'https://demo.test/website')+'/student/index.html?access=full'+(publicView?'&view=public':''),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  const Native=w.Date;w.Date=class extends Native{constructor(...args){super(...(args.length?args:['2035-01-01T08:00:00']));}static now(){return +new Native('2035-01-01T08:00:00');}};
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.ResizeObserver=class{observe(){}disconnect(){}};w.HTMLElement.prototype.scrollIntoView=()=>{};
  if(file){const values=new Map([[key,stored]]);Object.defineProperty(w,'localStorage',{value:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}});}else w.localStorage.setItem(key,stored);
  w.fetch=async()=>{calls++;return {status:404,ok:false,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify({error:'接口不存在。'})};};
 }});
 try{
  const w=dom.window;w.eval(code);assert.equal((await w.publicDemoTest.ready).ok,true);
  assert.equal(w.publicDemoTest.productClient.readContext().mode,'demo');
  assert.equal(w.publicDemoTest.studentHasFullAccess,!publicView,'explicit public static/file view must ignore legacy access=full; ordinary legacy full unchanged');
  if(publicView)assert.equal(w.document.body.textContent.includes('LOCAL-PRIVATE-CANARY'),false,'local private booking fields are not projected in public view');
  if(publicView) assert.equal(w.localStorage.getItem(key),stored,'public view must not seed or alter the local schedule envelope');
  else {
   const seeded=JSON.parse(w.localStorage.getItem(key)),previous=JSON.parse(stored);
   assert.deepEqual(seeded.slots,previous.slots,'Demo request seeding must preserve exact existing compact slot rows, unknown fields and price');
   assert.deepEqual(Object.fromEntries(Object.entries(seeded).filter(([name])=>!['bookingRequests','studentRequestDemoVersion'].includes(name))),previous,'Only approved request seed metadata may be appended');
   assert.equal(seeded.studentRequestDemoVersion,1);assert.equal(seeded.bookingRequests.filter(row=>row.demoStudentScenario).length,4);
  }
  assert.equal(calls,file?0:1);assert.deepEqual(errors,[]);
 }finally{dom.window.publicDemoTest?.productClient.destroy();dom.window.close();}
}
console.log('Public demo guard PASS: actual student entry at static JSON404 and native file URL, explicit public+accessfull remains preview, ordinary local full preserved, private canary absent, saved compact slot rows untouched with approved request-only metadata. jsdom, file storage adapter only; no browser/server claim.');
