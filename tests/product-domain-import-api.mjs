import assert from 'node:assert/strict';
import { setup, now, date, open } from './product-domain-support/fixture.mjs';
import { serializeSlots } from '../js/domain/schedule-codec.mjs';
import { createProductApi } from '../server/product/product-api.mjs';
import { signature } from '../server/product/business-values.mjs';
const error=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
for(const format of ['array','compact','json']) {
 const {command,store}=setup();
 const legacy={id:`legacy-${format}`,coachId:'legacy-coach',date,start:'07:00',end:'07:30',location:'A',booked:true,status:'Confirmed',lessonPrice:23.45,unknown:{preserve:format},student:{email:'one@test.local',name:'Legacy'}};
 let source=format==='array'?[legacy]:JSON.parse(serializeSlots([legacy],{scheduling:{unknownPlanning:{keep:true}},unknownEnvelope:{preserve:true},rinkPermissions:[{coachId:'coach1',rinkId:'rink-a',status:'approved'}]}));
 if(format==='json')source=JSON.stringify(source);
 const before=signature(store.readWorkspace().data),payload={source,coachMapping:{'legacy-coach':'coach1'}};
 const dry=command('a1','legacy-import',payload);assert.equal(dry.result.valid,true);assert.equal(signature(store.readWorkspace().data),before);
 command('a1','legacy-import',{...payload,dryRun:false});
 const after=store.readWorkspace().data,booking=after.slots.find(row=>row.id===legacy.id);
 assert.equal(booking.lessonPrice,23.45);assert.equal(booking.status,'Booked');assert.equal(booking.studentUserId,null);assert.deepEqual(booking.unknown,legacy.unknown);assert.equal(booking.availabilityLocation,'A');
 if(format!=='array') {
  assert.equal(after.legacyImports.at(-1).envelopeExtras.unknownEnvelope.preserve,true);
  assert.equal(after.scheduling.unknownPlanning.keep,true);
 }
 assert.equal(after.rinkPermissions.length,4,'Untrusted source never creates approvals');
}
{
 const {command}=setup();
 for(const source of [{version:9,slots:[]},{version:2,slots:['corrupt']},'not JSON'])error(()=>command('a1','legacy-import',{source}),'import-format');
 const result=command('a1','legacy-import',{source:[{...open('missing-map'),coachId:'unknown'}]});assert.equal(result.result.valid,false);assert(result.result.issues.some(row=>row.code==='coach-mapping'));
}
{
 const {store}=setup({slots:[open('public','09:00','17:00','A','coach1','2035-01-01')]});
 const handler=createProductApi();
 async function call(path,{method='GET',user=null,body,header}={}) {
  let response;
  const res={writeHead(status,headers){response={status,headers};},end(text){response.body=JSON.parse(text);}};
  const handled=await handler({req:{method,headers:{'idempotency-key':header},productBody:body},res,url:new URL(path,'https://example.test'),user,store,now});
  return {handled,...response};
 }
 let response=await call('/api/bootstrap');assert.equal(response.status,200);assert.equal(response.body.user,null);assert.deepEqual(Object.keys(response.body.data.coachProfiles),[]);assert.equal(response.body.data.slots.length,0);
 assert(response.body.data.availability.every(row=>row.start>='08:00'&&row.end<='11:00'));assert(!JSON.stringify(response.body).includes('PRIVATE-'));
 response=await call('/api/commands',{method:'POST',body:{id:'a',expectedRevision:0,type:'book',payload:{}}});assert.equal(response.status,400);
 response=await call('/api/commands',{method:'POST',header:'a',body:{id:'a',expectedRevision:0,type:'book',payload:{slotId:'public',lessonId:'l30'}}});assert.equal(response.status,401);
 response=await call('/api/other');assert.equal(response.handled,false);
 response=await call('/api/schedule/preview',{method:'POST',user:store.findUserById('s1'),body:{dates:[date]}});assert.equal(response.status,403);
}
console.log('Product import/API PASS: genuine old arrays/v2 compact/JSON, shared canonical codec, unknown envelope quarantine, explicit mapping/unclaimed, malformed formats, no auto grants, anonymous3h allowlist and typed handler failures. HTTP/auth/CSRF are A responsibilities, not mocked as passed.');
{
 const {command,store,service}=setup({coachProfiles:{}});
 const legacyProfile={id:'old-profile',coachId:'old-coach',name:'Imported real coach',rate:50,servedRinks:['A'],lessonOptions:[{id:'legacy-lesson',name:'Lesson',duration:30,price:50}],unknown:{retain:[1]}};
 command('a1','legacy-import',{dryRun:false,source:{coachProfiles:{'old-coach':legacyProfile}},coachMapping:{'old-coach':'coach1'}});
 const owned=service.bootstrap(store.findUserById('c1'),now).data.coachProfiles.coach1;
 assert.equal(owned.id,'coach1');assert.equal(owned.coachId,'coach1');
 assert.equal(store.readWorkspace().data.coachProfiles.coach1.id,'old-profile','GET projection never overwrites imported source identity');
 command('c1','save-profile',{profile:owned});
 assert.deepEqual(store.readWorkspace().data.coachProfiles.coach1.unknown,legacyProfile.unknown);
 assert.deepEqual(store.readWorkspace().data.legacyImports.at(-1).coachMapping,{'old-coach':'coach1'});
 assert.equal(store.readWorkspace().data.legacyImports.at(-1).profileIdentities[0].sourceProfileId,'old-profile');
}
console.log('Product imported profile identity PASS: explicit mapping retained, real-owner DTO can round-trip save without losing source ID trace or unknown fields.');
