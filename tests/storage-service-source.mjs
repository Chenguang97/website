import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs/promises";
import { build } from "./fixtures/owner-build.mjs";
import { serializeSlots } from "../js/domain/schedule-codec.mjs";

const planning = () => ({ configs:{},generatedConfigFingerprints:{},locks:[],blocks:[],templates:[],dateOverrides:[],suggestions:[] });
const row = id => ({id,coachId:"maya",date:"2035-01-08",start:"09:07",end:"09:39",location:"Fixture rink",availabilityLocation:"Fixture rink",booked:false,lessonPrice:73,unknown:{keep:[1]}});
const user = {id:"actual-coach",role:"coach",coachId:"maya",status:"active"};
const data = () => ({coachProfiles:{maya:{coachId:"maya",name:"Actual",rate:60,basePriceUnitMinutes:30,servedRinks:["Fixture rink"],homeRink:"Fixture rink",lessonOptions:[{id:"L",duration:30,price:60}]}},slots:[row("original")],scheduling:planning(),blockedExceptions:[],bookingRequests:[],rinks:[{id:"R",name:"Fixture rink",active:true}],freestyleSessions:[],rinkPermissions:[]});
async function bundle() {
  return (await build({stdin:{contents:`
    export {readScheduleState,readServiceOwnerState,readConfirmedServiceProjection,receiveServiceProjection,receivePublishedSchedule,fixture as ownerFixture} from './js/core/state.js';
    export {refreshLocalScheduleFacts} from './js/core/scheduling-transactions.js';
    export {readLocalScheduleSnapshot,persistSchedule,persistProfiles,persistBookingRequests} from './js/core/data-store.js';
    export {initializeLocalProfileData} from './js/core/application-bootstrap.js';
    export {prepareAvailabilityPublication} from './js/core/availability-operations.js';
  `,resolveDir:process.cwd()},bundle:true,write:false,format:"iife",globalName:"api",plugins:[{name:"explicit-source-port",setup(builder){
    builder.onLoad({filter:/[/\\]js[/\\]core[/\\]config\.js$/},async({path})=>({contents:await fs.readFile(path,"utf8")+`
      connectServiceSource({readContext:()=>globalThis.testSource.context,readSession:()=>globalThis.testSource.session,readBootstrap:()=>globalThis.testSource.packet,readPublicCoachProfiles:()=>[]});`,loader:"js"}));
  }}]})).outputFiles[0].text;
}
{
  let io=0;
  const testSource={context:{service:true,mode:"service",user},session:{user},packet:{service:true,user,revision:1,sequence:1,data:data(),capabilities:{timeZone:"America/Phoenix"}}};
  const storage={getItem(){io++;throw Error("No local reads in service");},setItem(){io++;throw Error("No local writes in service");},removeItem(){io++;throw Error("No local removal in service");}};
  const context=vm.createContext({testSource,localStorage:storage,URL,URLSearchParams,console});
  vm.runInContext(await bundle(),context);const api=context.api;
  assert.equal(io,0,"Service bootstrap never enters local plans or storage");
  api.ownerFixture.installDraftSlots([...api.readScheduleState().slots,{...row("service-later-draft"),date:"2035-01-09"}]);
  testSource.packet={...testSource.packet,revision:2,sequence:2,data:{...testSource.packet.data,slots:[row("cached-later")]}};
  assert.equal(api.readLocalScheduleSnapshot(),null);
  assert.equal(api.refreshLocalScheduleFacts(),false);
  assert.equal(api.receivePublishedSchedule(testSource.packet.data).reason,"source","Direct misuse of the legacy receiver is rejected");
  api.prepareAvailabilityPublication("maya");
  assert.deepEqual(Array.from(api.readScheduleState().publishedSlots,row=>row.id),["original"]);
  assert.equal(api.readServiceOwnerState().revision,1,"Changed cache cannot advance facts independently of typed revision");
  assert.equal(api.readConfirmedServiceProjection().revision,1);
  assert.equal(io,0);
  const packet={actorId:user.id,revision:2,sequence:2,data:testSource.packet.data};
  assert.equal(api.receiveServiceProjection(packet).ok,true);
  assert.deepEqual(Array.from(api.readScheduleState().publishedSlots,row=>row.id),["cached-later"]);
  assert.equal(api.readServiceOwnerState().revision,2);
  assert(api.readScheduleState().slots.some(row=>row.id==="service-later-draft"),"Typed refresh retains independent later draft");
  const stable=api.readScheduleState();
  for(const invalid of [{...packet,actorId:"foreign",revision:3},{...packet,revision:1,sequence:9},{...packet,sequence:1}]) {
    assert.equal(api.receiveServiceProjection(invalid).ok,false);assert.equal(api.readScheduleState(),stable);
  }
  assert.throws(()=>api.initializeLocalProfileData(),/本地资料/);
  testSource.context={service:true,mode:"error"};
  assert.equal(api.refreshLocalScheduleFacts(),false);assert.equal(api.readLocalScheduleSnapshot(),null);
  assert.equal(api.persistProfiles({}).reason,"remote-required");
  assert.equal(api.persistSchedule([],[],{},planning(),[]).reason,"remote-required");
  assert.equal(api.persistBookingRequests([]).reason,"remote-required");assert.equal(io,0,"Known service errors cannot fall back to local storage");
}
{
  let writes=0,removes=0;
  const key="ice-skating-coach-booking-slots-v12";
  const values={[key]:JSON.stringify([row("local-original")])};
  const testSource={context:{service:false,mode:"demo"},session:null,packet:null};
  const context=vm.createContext({testSource,URL,URLSearchParams,console,localStorage:{getItem:key=>values[key]??null,setItem(key,value){writes++;values[key]=value;},removeItem(key){removes++;delete values[key];}}});
  vm.runInContext(await bundle(),context);const api=context.api;
  const baseline=api.readScheduleState();
  api.ownerFixture.installDraftSlots([...baseline.slots,{...row("local-draft"),date:"2035-01-09"}]);
  const booked={...row("local-original"),booked:true,status:"Booked",student:{name:"Reserved"}};
  values[key]=serializeSlots([booked],{scheduling:planning(),blockedExceptions:[],bookingRequests:[]});
  const before={writes,removes};assert.equal(api.refreshLocalScheduleFacts(),true);
  assert.equal(api.readScheduleState().publishedSlots[0].booked,true);assert.equal(api.readScheduleState().publishedSlots[0].lessonPrice,73);
  assert(api.readScheduleState().slots.some(row=>row.id==="local-draft"),"Local external facts retain unpublished draft");
  assert.deepEqual({writes,removes},before,"Local external refresh is read-only");
}
console.log("Storage source PASS: cache-only change cannot bypass typed receiver; actor/revision/sequence rejection, service zero local IO/error refusal, local external booking refresh retains draft and price.");
