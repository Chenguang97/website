import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from './fixtures/owner-build.mjs';
import { createSchedulingConfig, schedulingConfigFingerprint } from '../js/domain/scheduling-config.mjs';
const coachId = 'real-coach', actorId = 'account-coach';
const plain = value => JSON.parse(JSON.stringify(value));
const config = { ...createSchedulingConfig(['Rink']), enabled: true, workHoursSource: 'availability' };
config.locations[0].windows = [{ days: [0,1,2,3,4,5,6], start: '08:00', end: '18:00' }];
const profile = { coachId, name: 'Actual', servedRinks: ['Rink'], rate: 80, lessonOptions: [{ id:'first45',name:'First 45',duration:45,price:123.45 }, { id:'preferred30',name:'Preferred 30',duration:30,price:80 }] };
const base = { coachProfiles: { [coachId]: profile }, slots: [], scheduling: { configs: { [coachId]: config }, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [], unknown: { saved: true } }, blockedExceptions: [], bookingRequests: [], rinks: [] };
async function create(data = base, now = null) {
  const runtime = `import {connectServiceSource} from ${JSON.stringify(new URL('../js/core/config.js', import.meta.url).pathname)};
  let actor=${JSON.stringify({id:actorId,role:'coach',status:'active',coachId})};
  export const readServiceContext=()=>({mode:'service',service:true,user:actor});
  export const productClient={readContext:readServiceContext,readSession:()=>({user:actor}),readBootstrap:()=>({...${JSON.stringify({revision:1,data})},service:true,user:actor,capabilities:{timeZone:'UTC'}}),readPublicCoachProfiles:()=>[]};
  export const requireServiceProjection=()=>productClient.readBootstrap().data;
  export const changeActor=id=>{actor={...actor,id};};connectServiceSource(productClient);`;
  const result = await build({ stdin:{contents:`import './js/service/runtime.js'; export * from './js/core/state.js'; export {createServiceOperations} from './js/service/operations.js'; export {prepareAvailabilityPublication} from './js/core/availability-operations.js'; export {changeActor} from './js/service/runtime.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'ownerTest',plugins:[{name:'synthetic-service',setup(b){b.onResolve({filter:/runtime\.js$/},args=>args.path.includes('service/runtime')||args.importer.endsWith('/js/service/operations.js')?{path:'runtime',namespace:'test'}:undefined);b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:runtime,resolveDir:process.cwd()}));}}] });
  const FixedDate=now ? class extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return new Date(now).getTime();} } : Date;
  const context=vm.createContext({URL,URLSearchParams,Date:FixedDate,console,localStorage:{getItem(){throw Error('no storage');},setItem(){throw Error('no storage');}}});
  vm.runInContext(result.outputFiles[0].text,context);return context.ownerTest;
}

const booked = { id:'confirmed',coachId,date:'2035-01-08',start:'12:00',end:'12:45',location:'Rink',booked:true,status:'Booked',lessonId:'historic',lessonName:'Historical',lessonDuration:45,lessonPrice:77.77,unknown:{retained:true},student:{name:'Actual student'} };
const initial=plain(base);initial.slots=[booked];
const scope={mode:'dates',start:'2035-01-08',end:'2035-01-08'};
async function generated() {
  const api=await create(initial);
  assert.equal(api.fixture.availabilityLesson(coachId).id,'preferred30');
  const days=[{date:scope.start,open:[{date:scope.start,start:'09:00',end:'09:30',location:'Rink'},{date:scope.start,start:'10:00',end:'10:20',location:'Rink',locked:true}],blocks:[]}];
  assert.equal(api.applyAvailabilityOptimization(coachId,plain(api.getSchedulingConfig(coachId)),days,scope).ok,true);
  const raw=plain(api.readScheduleState());
  const rows=raw.slots.filter(row=>!row.booked);
  assert.equal(rows.length,4);assert.equal(rows.at(-1).end,'10:20','optimizer remainder is also a display piece');
  assert(rows.every(row=>row.lessonDuration===45&&row.lessonPrice===123.45&&!('lessonId' in row)&&!('note' in row)&&!('student' in row)));
  assert.deepEqual([...new Set(rows.map(row=>row.planningSource))].sort(),['generated','manual']);
  return {api,raw};
}
function payload(raw,{provenance=true,note}={}) {
  const fields=['id','date','start','end','location',...(provenance?['planningSource']:[])];
  const openSlots=raw.slots.filter(row=>!row.booked).map(row=>Object.fromEntries(fields.filter(key=>row[key]!==undefined).map(key=>[key,row[key]])));
  if(note!==undefined)for(const row of openSlots)row.note=note;
  const scheduling=raw.scheduling;
  return {coachId,openSlots,config:scheduling.configs[coachId],planning:Object.fromEntries(['locks','blocks','templates','dateOverrides'].map(key=>[key,scheduling[key]])),blockedExceptions:[]};
}
function capture(api,candidate,id='generated',options={}) { const result=api.captureServiceAvailabilityPublication({coachId,commandId:id,candidate,...options});assert.equal(result.ok,true,JSON.stringify(result));return result.submission; }
function receipt(candidate,id='generated',revision=2) {
  const data=plain(initial);data.slots=[booked,...candidate.openSlots.map(row=>({...Object.fromEntries(Object.entries(row).filter(([key])=>key!=='metadataSourceId')),coachId,booked:false,availabilityLocation:row.location}))];
  data.blockedExceptions=candidate.blockedExceptions.map(row=>({...row,coachId,location:'Unavailable'}));
  data.scheduling={...data.scheduling,...candidate.planning,configs:{[coachId]:plain(candidate.config)},generatedConfigFingerprints:{[coachId]:schedulingConfigFingerprint(candidate.config)}};
  return {ok:true,actorId,commandId:id,ackRevision:revision,revision,data};
}
for(const note of [undefined,'']) {
  const {api,raw}=await generated(),candidate=payload(raw,{note}),token=capture(api,candidate),ack=receipt(candidate);
  const before=JSON.stringify(candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,false,'actual optimizer first45 display shape and absent/empty note acknowledge sparse supply');
  assert.deepEqual(plain(api.readScheduleState().slots).sort((a,b)=>a.id.localeCompare(b.id)),plain(api.readScheduleState().publishedSlots).sort((a,b)=>a.id.localeCompare(b.id)));
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.booked)),booked,'price snapshot and all booking fields unchanged');
  assert.equal(api.undoAvailabilityDraft().reason,'empty');assert.equal(JSON.stringify(candidate),before);
  const fresh=await create(ack.data);assert.equal(fresh.readAvailabilityChanges().dirty,false,'confirmed sparse supply initializes clean');
}
for(const field of ['planningSource','unknown','lessonPrice','lessonName','note']) {
  const {api,raw}=await generated();
  if(field==='unknown')raw.slots.find(row=>!row.booked).unknown={unsent:true};
  if(field==='lessonPrice')raw.slots.find(row=>!row.booked).lessonPrice=999.99;
  if(field==='lessonName')raw.slots.find(row=>!row.booked).lessonName='Preferred 30';
  if(field==='note')raw.slots.find(row=>!row.booked).note='unsent text';
  if(field!=='planningSource')api.fixture.restoreAvailability({...api.fixture.captureAvailability(),slots:raw.slots});
  const candidate=payload(raw,{provenance:field!=='planningSource'}),token=capture(api,candidate),ack=receipt(candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,true,`unsent ${field} is not a display default`);
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>!row.booked)[field]),plain(raw.slots.find(row=>!row.booked)[field]));
  assert.equal(api.undoAvailabilityDraft().ok,true);
  assert.equal(api.readAvailabilityChanges().dirty,false,'pre-submit Undo drops unsent portion and keeps persisted generated supply');
  assert.equal(api.readScheduleState().slots.filter(row=>!row.booked).length,4);
}
{
  const {api,raw}=await generated();
  // An empty view of an omitted note is harmless; textual edits remain above.
  raw.slots.find(row=>!row.booked).note='';
  api.fixture.restoreAvailability({...api.fixture.captureAvailability(),slots:raw.slots});
  const candidate=payload(raw),token=capture(api,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt(candidate)).availabilityDirty,false);
}
{
  const {api,raw}=await generated(),candidate=payload(raw),token=capture(api,candidate),ack=receipt(candidate);
  const before=api.readScheduleState();assert.equal(api.confirmServiceAvailabilityPublication(token,{ok:false}).reason,'unconfirmed');assert.strictEqual(api.readScheduleState(),before);
  api.applyOpenAvailabilityPlan(coachId,{removed:[],added:[{date:scope.start,start:'14:00',end:'15:00',location:'Rink',note:'later'}]},scope);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,true);
  assert(api.readScheduleState().slots.some(row=>row.note==='later'));
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false);
  assert.equal(api.readScheduleState().slots.filter(row=>!row.booked).length,4,'Undo keeps submitted optimization');
  api.addAvailabilityBlocks([{id:'after',coachId,date:scope.start,start:'16:00',end:'17:00',reason:'later'}]);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).alreadyConfirmed,true);assert.equal(api.readAvailabilityChanges().dirty,true);
  assert.equal(api.confirmServiceAvailabilityPublication(token,{...ack,actorId:'other'}).ok,false);
  assert.equal(api.receiveServiceProjection({actorId,revision:3,data:ack.data}).ok,true);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).reason,'stale');
}

async function safety({unknown=false,pending=false}={}) {
  const {api}=await generated();
  if(unknown){const snap=plain(api.fixture.captureAvailability());snap.slots.find(row=>!row.booked).unknown={notSent:true};api.fixture.restoreAvailability(snap);}
  if(pending)api.applyOpenAvailabilityPlan(coachId,{removed:[],added:[{date:scope.start,start:'14:00',end:'15:00',location:'Rink'}]},scope);
  api.addAvailabilityBlocks([{id:'new-rest',coachId,date:scope.start,start:'09:00',end:'09:30',reason:'confirmed safety closure'}]);
  const prepared=api.prepareAvailabilityPublication(coachId);assert.equal(prepared.ok,true);assert(prepared.closedMinutes>0);
  const raw=plain(api.readScheduleState()),candidate=payload({...raw,slots:plain(prepared.safe)});
  candidate.blockedExceptions=[{id:'new-rest',date:scope.start,start:'09:00',end:'09:30',reason:'confirmed safety closure'}];
  if(pending)candidate.openSlots=candidate.openSlots.filter(row=>row.start<'14:00');
  return {api,prepared,raw,candidate};
}
{
  const {api,prepared,raw,candidate}=await safety();
  const token=capture(api,candidate,'safe',{acceptedSafety:prepared}),ack=receipt(candidate,'safe');
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,false,'explicitly accepted safety closure acknowledges raw removed pieces');
  assert.equal(api.readScheduleState().slots.filter(row=>!row.booked).length,candidate.openSlots.length);
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.booked)),booked);
  assert.equal(api.undoAvailabilityDraft().reason,'empty','accepted geometry cannot be resurrected by old Undo');
  assert.equal(raw.slots.filter(row=>!row.booked).length,4,'raw was not changed during preparation/capture');
}
for(const variant of ['unknown','pending']) {
  const {api,prepared,candidate}=await safety({[variant]:true});
  const token=capture(api,candidate,'safe-'+variant,{acceptedSafety:prepared});
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt(candidate,'safe-'+variant)).availabilityDirty,true,`safe confirmation does not acknowledge unsent ${variant}`);
  if(variant==='unknown')assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.unknown?.notSent).unknown),{notSent:true});
  else assert(api.readScheduleState().slots.some(row=>!row.booked&&row.start==='14:00'&&row.end==='15:00'));
  assert.equal(api.undoAvailabilityDraft().ok,true); // undo new-rest; still cannot reopen confirmed closure
  while(api.undoAvailabilityDraft().ok){}
  assert.equal(api.readAvailabilityChanges().dirty,false,'partial Undo removes only unsubmitted work');
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.booked)),booked);
}
{
  const {api,prepared,candidate}=await safety(),before=api.readScheduleState(),history=plain(api.fixture.captureAvailability());
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'wrong-context-actor',candidate,acceptedSafety:{...prepared,actorId:'other'}}).reason,'safety-scope');
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'wrong-context-coach',candidate,acceptedSafety:{...prepared,coachId:'other'}}).reason,'safety-scope');
  const bad=plain(candidate);bad.openSlots[0].end='23:59';
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'bad-wire',candidate:bad,acceptedSafety:prepared}).reason,'safety');
  assert.strictEqual(api.readScheduleState(),before);assert.deepEqual(plain(api.fixture.captureAvailability()),history);
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'bad-minutes',candidate,acceptedSafety:{...prepared,closedMinutes:prepared.closedMinutes+1}}).reason,'safety');
  const forged=plain(prepared);forged.safe.find(row=>row.booked).lessonPrice=1;
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'bad-booking',candidate,acceptedSafety:forged}).reason,'safety');
  const token=capture(api,candidate,'safe-pending',{acceptedSafety:prepared}),ack=receipt(candidate,'safe-pending');
  prepared.safe.length=0; // caller alias cannot change frozen captured context
  assert.equal(api.confirmServiceAvailabilityPublication(token,{ok:false}).reason,'unconfirmed');assert.strictEqual(api.readScheduleState(),before);
  api.applyOpenAvailabilityPlan(coachId,{removed:[],added:[{date:scope.start,start:'14:00',end:'15:00',location:'Rink',note:'later'}]},scope);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,true);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).alreadyConfirmed,true);
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'stale',candidate,acceptedSafety:{...prepared,safe:[],basis:before.revision}}).reason,'safety-stale');
}

const rangeMinutes = rows => rows.filter(row=>!row.booked&&row.coachId===coachId).reduce((sum,row)=>sum+Number(row.end.slice(0,2))*60+Number(row.end.slice(3))-Number(row.start.slice(0,2))*60-Number(row.start.slice(3)),0);
const globalConfig = {...plain(config),locations:[{name:'Rink',included:true,address:'',windows:[]}],lunch:{mode:'fixed',start:'12:00',end:'13:00',duration:60},rests:[{days:[0,1,2,3,4,5,6],start:'10:00',end:'10:15'}],onlinePreparationMinutes:15};
const multi = plain(base);multi.slots=[booked,...Array.from({length:21},(_,i)=>({id:'day-'+i,coachId,date:new Date(Date.UTC(2035,0,8+i)).toISOString().slice(0,10),start:'08:00',end:'18:00',location:'Rink',availabilityLocation:'Rink',booked:false}))];
for(const changed of [false,true]) {
  const seed=plain(multi);if(!changed)seed.scheduling.configs[coachId]=plain(globalConfig);
  const api=await create(seed);
  api.applyAvailabilityOptimization(coachId,globalConfig,[{date:scope.start,open:[{date:scope.start,start:'08:00',end:'12:00',location:'Rink'},{date:scope.start,start:'13:00',end:'18:00',location:'Rink'}],blocks:[]}],scope);
  const before=api.readScheduleState(),history=plain(api.fixture.captureAvailability()),prepared=api.prepareAvailabilityPublication(coachId);
  assert.equal(prepared.ok,true,JSON.stringify(prepared));assert(prepared.closedMinutes>0);assert.strictEqual(api.readScheduleState(),before,'prepare/declining confirmation cannot mutate raw state');
  assert.deepEqual(plain(api.fixture.captureAvailability()),history,'prepare cannot write Undo history');
  assert.equal(prepared.closedMinutes,rangeMinutes(before.slots)-rangeMinutes(prepared.safe),'confirmation minutes include every affected date exactly');
  const second=prepared.safe.filter(row=>!row.booked&&row.date==='2035-01-09');
  if(!changed){assert.equal(second.length,1);assert.equal(second[0].start,'08:00');assert.equal(second[0].end,'18:00','same global policy does not mechanically recompile untouched dates');continue;}
  assert(prepared.closedMinutes>=20*75,'global fixed lunch/rest applies to untouched future supply');
  assert.equal(new Set(prepared.safe.filter(row=>!row.booked).map(row=>row.date)).size,21);
  assert(second.length>1);assert(second.every(row=>!(row.start<'13:00'&&row.end>'12:00')&&!(row.start<'10:15'&&row.end>'10:00')));
  const raw=plain(before),candidate=payload({...raw,slots:plain(prepared.safe)}),token=capture(api,candidate,'global-safe',{acceptedSafety:prepared}),ack=receipt(candidate,'global-safe');
  assert.equal(api.confirmServiceAvailabilityPublication(token,{ok:false}).reason,'unconfirmed');assert.strictEqual(api.readScheduleState(),before);
  api.addAvailabilityBlocks([{id:'later-day',coachId,date:'2035-01-29',start:'17:00',end:'18:00',reason:'after network send'}]);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,true);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false,'global accepted compiler geometry survives Undo of later work');
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.booked)),booked);
}
{
  const seed=plain(multi);seed.slots.push({id:'past-supply',coachId,date:'2000-01-01',start:'08:00',end:'18:00',location:'Rink',booked:false},{id:'started-supply',coachId,date:scope.start,start:'08:00',end:'10:00',location:'Rink',booked:false,unknown:'inflight'},{id:'foreign-supply',coachId:'other',date:scope.start,start:'08:00',end:'18:00',location:'Rink',booked:false});
  seed.slots=seed.slots.filter(row=>row.id!=='day-0');seed.slots.push({id:'__proto__',coachId,date:scope.start,start:'01:00',end:'02:00',location:'Rink',booked:false});
  const api=await create(seed,'2035-01-08T09:30:00.000Z');api.setSchedulingConfig(coachId,globalConfig);
  const prepared=api.prepareAvailabilityPublication(coachId);assert.equal(prepared.ok,true);
  assert.equal(Object.hasOwn(prepared.metadataSources,'__proto__'),true);assert.equal(prepared.metadataSources.__proto__,'__proto__');
  for(const id of ['past-supply','started-supply','foreign-supply','confirmed','__proto__'])assert.deepEqual(plain(prepared.safe.find(row=>row.id===id)),seed.slots.find(row=>row.id===id),'safe compile preserves '+id);
}
{
  const {api,prepared,candidate}=await safety();let cache={revision:1,data:plain(initial)},commands=[],commitCount=0,release;const wait=new Promise(done=>release=done);
  const client={readContext:()=>({mode:'service'}),readBootstrap:()=>cache,readSession:()=>({user:{id:actorId,role:'coach',status:'active',coachId}}),createCommand:(type,payload,{expectedRevision})=>Object.freeze({id:'same-safe-operation',type,payload:plain(payload),expectedRevision}),async executeCommand(command){commands.push(plain(command));await wait;if(!commitCount){commitCount++;cache={revision:2,data:receipt(candidate).data};return {ok:false,status:0,code:'network',retryable:true};}return {ok:true,status:200,data:{revision:2}};}};
  const operations=api.createServiceOperations({client,loadOwner:async()=>api});assert.equal((await operations.initializeServiceOperations()).ok,true);
  const before=api.readScheduleState(),pending=operations.publishCoachAvailability(candidate,{acceptedSafety:prepared});
  assert.equal(commands.length,1,'capture and accepted context freeze before the first await');
  assert.equal(JSON.stringify(commands[0]).includes('acceptedSafety'),false,'private context never enters command/HTTP body');
  prepared.safe.length=0;release();const lost=await pending;assert.equal(lost.committed,'unknown');assert.strictEqual(api.readScheduleState(),before,'failed response cannot install safe geometry');
  api.addAvailabilityBlocks([{id:'later-retry',coachId,date:scope.start,start:'16:00',end:'17:00',reason:'later'}]);
  const retried=await operations.retryServiceOperation(lost);assert.equal(retried.applied,true);assert.equal(commitCount,1);assert.deepEqual(commands[0],commands[1]);assert.equal(api.readAvailabilityChanges().dirty,true);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false,'same-key retry uses frozen accepted context and keeps only later work');
}
{
  const seed=plain(multi);seed.slots.find(row=>row.id==='day-1').storedUnknown={mustRetain:true};
  const api=await create(seed);api.applyAvailabilityOptimization(coachId,globalConfig,[{date:scope.start,open:[{date:scope.start,start:'08:00',end:'12:00',location:'Rink'},{date:scope.start,start:'13:00',end:'18:00',location:'Rink'}],blocks:[]}],scope);
  const prepared=api.prepareAvailabilityPublication(coachId),candidate=payload({...plain(api.readScheduleState()),slots:plain(prepared.safe)}),token=capture(api,candidate,'stored-unknown-safe',{acceptedSafety:prepared});
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt(candidate,'stored-unknown-safe')).availabilityDirty,true,'compiled replacement IDs cannot pretend to persist old unknown metadata missing from wire');
  assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.id==='day-1').storedUnknown),{mustRetain:true});
}
for(const modified of [false,true]) {
  const seed=plain(multi);seed.slots.find(row=>row.id==='day-1').storedUnknown={server:true};
  const api=await create(seed);api.applyAvailabilityOptimization(coachId,globalConfig,[{date:scope.start,open:[{date:scope.start,start:'08:00',end:'12:00',location:'Rink'},{date:scope.start,start:'13:00',end:'18:00',location:'Rink'}],blocks:[]}],scope);
  if(modified){const snap=plain(api.fixture.captureAvailability());snap.slots.find(row=>row.id==='day-1').storedUnknown={server:true,unsent:true};api.fixture.restoreAvailability(snap);}
  const prepared=api.prepareAvailabilityPublication(coachId),candidate=payload({...plain(api.readScheduleState()),slots:plain(prepared.safe)}),before=JSON.stringify(candidate),raw=api.readScheduleState();
  const compiled=api.compileServiceAvailabilityPublication({coachId,candidate,acceptedSafety:prepared});assert.equal(compiled.ok,true,JSON.stringify(compiled));assert.strictEqual(api.readScheduleState(),raw);assert.equal(JSON.stringify(candidate),before);
  assert(Object.isFrozen(compiled.candidate)&&Object.isFrozen(compiled.candidate.openSlots[0]));
  assert(compiled.candidate.openSlots.filter(row=>row.id.startsWith('day-1-')).every(row=>row.metadataSourceId==='day-1'),'server-known original source is explicitly on frozen wire');
  assert(compiled.candidate.openSlots.filter(row=>row.id.startsWith('slot-')).every(row=>!('metadataSourceId' in row)),'new unsaved source must never become server metadata authority');
  const invalid=plain(compiled.candidate);invalid.openSlots.find(row=>row.metadataSourceId).metadataSourceId='confirmed';
  assert.equal(api.captureServiceAvailabilityPublication({coachId,commandId:'foreign-lineage',candidate:invalid,acceptedSafety:prepared}).reason,'safety-source');
  const token=capture(api,compiled.candidate,'confirmed-inheritance',{acceptedSafety:compiled.acceptedSafety}),ack=receipt(compiled.candidate,'confirmed-inheritance');
  for(const row of ack.data.slots.filter(row=>row.id.startsWith('day-1-')))row.storedUnknown={server:true};
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,modified,'only actually confirmed unchanged saved metadata can join compiled ack basis');
  if(modified)assert.deepEqual(plain(api.readScheduleState().slots.find(row=>row.id==='day-1').storedUnknown),{server:true,unsent:true});
  else {assert.equal(api.undoAvailabilityDraft().reason,'empty');assert(api.readScheduleState().slots.filter(row=>row.id.startsWith('day-1-')).every(row=>row.storedUnknown.server));}
}

console.log('Generated/safe availability ack PASS (actual optimizer/prepare/operations owner + synthetic receipts, no HTTP): first45 vs preferred30, 15-minute/remainder/manual/generated pieces, sent provenance, absent/empty note, unknown/price/text/provenance sent-only, partial Undo, later edits/Undo, failed/duplicate/stale/foreign receipts and booked snapshot isolation; explicit acceptedSafety source mask, scope/version/wire/minutes validation, partial known/unknown preservation, global21-date policy changes vs unchanged policy, decline/failure purity, past/started/foreign isolation and frozen-context same-key retry; explicit metadataSources and compile-before-command readonly lineage, command-only pointers and actual confirmed inheritance.');
