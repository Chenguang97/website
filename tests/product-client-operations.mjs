import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';
import { createServiceOperations } from '../js/service/operations.js';
import { createProductClient } from '../js/service/client.js';
const packet = body => ({ ok:true,status:200,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body) });
const source = `export {productClient} from './js/service/runtime.js'; export * from './js/service/operations.js'; export const owner = () => import('./js/core/state.js');`;
const bundle = buildSync({ stdin:{contents:source,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'operationTest' }).outputFiles[0].text;
const dom = new JSDOM('',{url:'https://operation.test/coach/index.html',runScripts:'outside-only'}), w=dom.window;
const user={id:'real-actor',role:'coach',status:'active',coachId:'actual-coach',email:'real@test',name:'Actual'};
let actor=user,revision=1;
const profile={coachId:user.coachId,name:'Actual',bio:'',rate:80,basePriceUnitMinutes:30,servedRinks:['Rink'],lessonOptions:[{id:'actual-lesson',name:'Actual',duration:30,price:80}],unknown:{keep:true}};
let data={schemaVersion:1,coachProfiles:{[user.coachId]:profile},slots:[],scheduling:{configs:{},generatedConfigFingerprints:{},locks:[],blocks:[],templates:[],dateOverrides:[],suggestions:[]},blockedExceptions:[],bookingRequests:[],rinks:[],freestyleSessions:[]};
let lose="network", rejectNext=false;const receipts=new Map(),requests=[];
w.fetch=async(url,options)=>{
  const path=new URL(url).pathname;
  if(path==='/api/auth/session')return packet({service:true,user:actor,csrfToken:'csrf'});
  if(path==='/api/bootstrap')return packet({service:true,user:actor,revision,data,capabilities:{}});
  if(path==='/api/commands'){
    if(rejectNext){rejectNext=false;return {ok:false,status:401,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify({code:'unauthenticated',message:'session revoked'})};}
    const command=JSON.parse(options.body);requests.push(command);
    if(!receipts.has(command.id)){
      if(command.type==='save-profile')data={...data,coachProfiles:{...data.coachProfiles,[user.coachId]:command.payload.profile}};
      revision++;receipts.set(command.id,{ok:true,revision,result:{committed:true},data});
    }
    if(lose){const fault=lose;lose=false;
      if(fault==='http502')return {ok:false,status:502,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify({code:'proxy',message:'proxy failed after commit'})};
      if(fault==='protocol')return {ok:true,status:200,headers:new Headers({'content-type':'application/json'}),text:async()=>'{incomplete'};
      if(fault==='incomplete-success')return packet({ok:true,revision});
      throw Error('response lost after commit');}
    return packet(receipts.get(command.id));
  }
  throw Error(path);
};
Object.defineProperty(w,'localStorage',{value:{getItem(){throw Error('No local source');},setItem(){throw Error('No local success');},removeItem(){throw Error('No clear');}}});
try{
  w.eval(bundle);const api=w.operationTest,client=api.productClient;
  assert.equal((await client.getSession()).ok,true);assert.equal((await client.getBootstrap()).ok,true);
  const owner=await api.owner();assert.equal((await api.initializeServiceOperations()).ok,true);const editing={...profile,bio:'Submitted'};owner.replaceCoachProfileDraft(user.coachId,editing);
  const promise=api.saveCoachProfile(editing);assert.equal(typeof promise.then,'function');assert.equal(promise.ok,undefined,'Promise is never a synchronous success receipt');
  owner.recordCoachProfileUndo();owner.replaceCoachProfileDraft(user.coachId,{...editing,bio:'Immediate next edit'});
  const lost=await promise;assert.equal(lost.ok,false);assert.equal(lost.committed,'unknown');assert.equal(owner.readProfileState(user.coachId).saved.bio,'');assert.equal(owner.readProfileState(user.coachId).effective.bio,'Immediate next edit');
  owner.recordCoachProfileUndo();owner.replaceCoachProfileDraft(user.coachId,{...editing,bio:'Typed later'});
  const success=await api.retryServiceOperation(lost);assert.equal(success.ok,true);assert.equal(success.committed,true);assert.equal(success.applied,true);assert.strictEqual(success.operation.submission,lost.operation.submission);
  assert.deepEqual(requests[0],requests[1]);assert.equal(Object.hasOwn(requests[0].payload.profile,"coachId"),false);assert.equal(owner.readProfileState(user.coachId).saved.bio,'Submitted');assert.equal(owner.readProfileState(user.coachId).effective.bio,'Typed later');assert.equal(owner.readProfileState(user.coachId).dirty,true);
  assert.equal(owner.undoCoachProfileDraft(user.coachId).ok,true);assert.equal(owner.readProfileState(user.coachId).effective.bio,'Immediate next edit');
  assert.equal(owner.undoCoachProfileDraft(user.coachId).ok,true);assert.equal(owner.readProfileState(user.coachId).effective.bio,'Submitted');assert.equal(owner.readProfileState(user.coachId).dirty,false);
  owner.replaceCoachProfileDraft(user.coachId,{...owner.readProfileState(user.coachId).saved,bio:'Typed later'});
  data={...data,slots:[{id:'real-booking',coachId:user.coachId,date:'2035-01-08',start:'09:00',end:'09:30',booked:true,status:'Booked',lessonPrice:70,unknown:{keep:1}}]};revision=3;
  assert.equal((await api.refreshServiceState()).applied,true);const newer=owner.readScheduleState();
  const oldReplay=await api.retryServiceOperation(lost);assert.equal(oldReplay.ok,true);assert.equal(oldReplay.stale,true);assert.equal(oldReplay.applied,true);assert.strictEqual(owner.readScheduleState(),newer);assert.equal(owner.readProfileState(user.coachId).effective.bio,'Typed later');
  for(const fault of ['http502','protocol','incomplete-success']){
    const candidate={...owner.readProfileState(user.coachId).saved,bio:`Submitted-${fault}`};
    owner.replaceCoachProfileDraft(user.coachId,candidate);lose=fault;const beforeCount=receipts.size;
    const pending=api.saveCoachProfile(candidate);owner.replaceCoachProfileDraft(user.coachId,{...candidate,bio:`Local-${fault}`});
    const uncertain=await pending;assert.equal(uncertain.ok,false);assert.equal(uncertain.committed,'unknown');assert.equal(uncertain.retryable,true);assert.equal(receipts.size,beforeCount+1);
    assert.equal(owner.readProfileState(user.coachId).effective.bio,`Local-${fault}`);
    if(fault==='protocol') { rejectNext=true;const refused=await api.retryServiceOperation(uncertain);assert.equal(refused.ok,false);assert.equal(refused.committed,'unknown','later 401 cannot disprove earlier DB commit');await client.getSession();await client.getBootstrap(); }
    const retried=await api.retryServiceOperation(uncertain);assert.equal(retried.ok,true);assert.equal(retried.applied,true);assert.equal(receipts.size,beforeCount+1,'same-key retry never executes business twice');assert.deepEqual(requests.at(-1),requests.at(-2));
    assert.equal(owner.readProfileState(user.coachId).saved.bio,`Submitted-${fault}`);assert.equal(owner.readProfileState(user.coachId).effective.bio,`Local-${fault}`);
  }
  // An already-stale explicit candidate also cannot acknowledge newer local values.
  const olderCandidate={...owner.readProfileState(user.coachId).saved,bio:'Explicit older A'};
  const retained=owner.readProfileState(user.coachId).effective.bio;
  const older=await api.saveCoachProfile(olderCandidate);assert.equal(older.applied,true);assert.equal(owner.readProfileState(user.coachId).effective.bio,retained);assert.equal(owner.readProfileState(user.coachId).dirty,true);
  actor=null;const expired=await api.refreshServiceState();assert.equal(expired.code,'session-expired');assert.equal(expired.requiresAuth,true);assert.equal(client.readBootstrap(),null);assert.equal(owner.readServiceOwnerState().identityCurrent,false);
  const stopped=requests.length;assert.equal((await api.executeServiceCommand('book',{slotId:'old'})).ok,false);assert.equal(requests.length,stopped,'quarantined owner cannot continue old-scope commands');
  actor={...user,id:'other-actor'};await client.getSession();await client.getBootstrap();const count=requests.length;
  assert.equal((await api.retryServiceOperation(lost)).code,'actor');assert.equal(requests.length,count);
  client.destroy();
}finally{w.close();}
{
  let loads=0;const client=createProductClient({staticFile:true});await client.getSession();
  const operations=createServiceOperations({client,loadOwner:async()=>{loads++;throw Error('must not load');}});
  assert.equal((await operations.executeServiceCommand('book',{slotId:'x'})).ok,false);assert.equal(loads,0);client.destroy();
}
console.log('Product client operations PASS (mock transport + real owner): lazy evaluation, typed async receipts, lost-after-commit same-id retry, saved/draft isolation, later-edit preservation, stale replay without rollback, actor switch refusal, no local storage. Not a real HTTP/DB test.');
