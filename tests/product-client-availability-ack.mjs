import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from './fixtures/owner-build.mjs';
import { createSchedulingConfig, schedulingConfigFingerprint } from '../js/domain/scheduling-config.mjs';
const coachId = 'real-coach', actorId = 'account-coach';
const plain = value => JSON.parse(JSON.stringify(value));
const config = { ...createSchedulingConfig(['Rink']), enabled: true, workHoursSource: 'availability' };
config.locations[0].windows = [{ days: [0,1,2,3,4,5,6], start: '08:00', end: '18:00' }];
const profile = { coachId, name: 'Actual', servedRinks: ['Rink'], rate: 80, lessonOptions: [{ id: 'lesson', duration: 30, price: 80 }] };
const base = { coachProfiles: { [coachId]: profile }, slots: [], scheduling: { configs: { [coachId]: config }, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [], unknown: { saved: true } }, blockedExceptions: [], bookingRequests: [], rinks: [] };
async function create(data = base) {
  const runtime = `import {connectServiceSource} from ${JSON.stringify(new URL('../js/core/config.js', import.meta.url).pathname)};
  let actor=${JSON.stringify({id:actorId,role:'coach',status:'active',coachId})};
  export const readServiceContext=()=>({mode:'service',service:true});
  export const productClient={readContext:readServiceContext,readSession:()=>({user:actor}),readBootstrap:()=>(${JSON.stringify({revision:1,data})}),readPublicCoachProfiles:()=>[]};
  export const requireServiceProjection=()=>productClient.readBootstrap().data;
  export const changeActor=id=>{actor={...actor,id};};connectServiceSource(productClient);`;
  const result = await build({ stdin:{contents:`import './js/service/runtime.js'; export * from './js/core/state.js'; export {changeActor} from './js/service/runtime.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'ownerTest',plugins:[{name:'synthetic-service',setup(b){b.onResolve({filter:/(?:^|\/)service\/runtime\.js$/},()=>({path:'runtime',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:runtime,resolveDir:process.cwd()}));}}] });
  const context=vm.createContext({URL,URLSearchParams,Date,console,localStorage:{getItem(){throw Error('no storage');},setItem(){throw Error('no storage');}}});
  vm.runInContext(result.outputFiles[0].text,context);return context.ownerTest;
}
const block = (id, extra={}) => ({id,coachId,date:'2035-01-08',start:'20:00',end:'20:30',reason:'不可预约时间',...extra});
const wire = rows => Array.from(rows, ({id,date,start,end,reason,note})=>({id,date,start,end,...(reason===undefined?{}:{reason}),...(note===undefined?{}:{note})}));
const receipt = (id,data,revision=2) => ({ok:true,actorId,commandId:id,ackRevision:revision,revision,data});
function captured(api,id,candidate){ const result=api.captureServiceAvailabilityPublication({coachId,commandId:id,candidate});assert.equal(result.ok,true);return result.submission; }
function confirmed(data, candidate) {
  const next=plain(data);
  if(candidate.config){next.scheduling.configs[coachId]=plain(candidate.config);next.scheduling.generatedConfigFingerprints[coachId]=schedulingConfigFingerprint(candidate.config);}
  if(candidate.blockedExceptions)next.blockedExceptions=candidate.blockedExceptions.map(row=>({...data.blockedExceptions.find(saved=>saved.id===row.id),...row,coachId,location:'Unavailable'}));
  return next;
}
{
  const api=await create(),rows=Array.from({length:13},(_,i)=>block('week-'+i,{date:`2035-01-${String(i+8).padStart(2,'0')}`}));
  api.addAvailabilityBlocks(rows);
  const candidate={coachId,openSlots:[],blockedExceptions:wire(rows),config:plain(api.getSchedulingConfig(coachId))};
  assert.deepEqual(candidate.config.locations[0].windows,[]);
  const input=JSON.stringify(candidate),token=captured(api,'full',candidate);
  const next=confirmed(base,candidate),ack=receipt('full',next);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).availabilityDirty,false,'sparse derived metadata plus legitimate config normalization are acknowledged');
  assert.equal(api.readScheduleState().blockedExceptions.length,13);
  assert.deepEqual(plain(api.readScheduleState().blockedExceptions),next.blockedExceptions);
  assert.equal(api.undoAvailabilityDraft().reason,'empty','fully submitted history is retired');
  assert.equal(JSON.stringify(candidate),input,'capture never mutates candidate');
  api.addAvailabilityBlocks([block('after')]);
  assert.equal(api.confirmServiceAvailabilityPublication(token,ack).alreadyConfirmed,true);
  assert.equal(api.readAvailabilityChanges().dirty,true,'duplicate ack cannot consume a later edit');
  const held=api.readScheduleState();
  assert.equal(api.confirmServiceAvailabilityPublication(token,{...ack,revision:1}).ok,false);
  assert.strictEqual(api.readScheduleState(),held);
  assert.equal(api.confirmServiceAvailabilityPublication(token,{...ack,actorId:'foreign'}).ok,false);
  api.changeActor('other');assert.equal(api.confirmServiceAvailabilityPublication(token,ack).reason,'actor');
}
for(const omitted of ['reason','unknown']) {
  const api=await create(),row=block('partial',{unknown:{new:true}});
  if(omitted==='reason')delete row.unknown;
  api.addAvailabilityBlocks([row]);
  const sent=wire([row]);if(omitted==='reason')delete sent[0].reason;
  const candidate={coachId,openSlots:[],blockedExceptions:sent},token=captured(api,'partial-'+omitted,candidate);
  const next=confirmed(base,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('partial-'+omitted,next)).ok,true);
  assert.equal(api.readAvailabilityChanges().dirty,true,`unsent ${omitted} must not be acknowledged`);
  assert.deepEqual(plain(api.readScheduleState().blockedExceptions[0][omitted]),plain(row[omitted]));
  assert.equal(api.undoAvailabilityDraft().ok,true,'partial submission retains useful Undo');
  assert.deepEqual(plain(api.readScheduleState().blockedExceptions),next.blockedExceptions,'Undo drops unsent metadata without deleting accepted blocks');
  assert.equal(api.readAvailabilityChanges().dirty,false);
}
{
  const data=plain(base);data.blockedExceptions=[block('old',{location:'Unavailable',unknown:{saved:true}})];
  const api=await create(data);api.fixture.removeBlock('old');api.addAvailabilityBlocks([block('old',{unknown:{saved:true}})]);
  const candidate={coachId,openSlots:[],blockedExceptions:wire(api.readScheduleState().blockedExceptions)},token=captured(api,'old-unknown',candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('old-unknown',confirmed(data,candidate))).availabilityDirty,false,'unchanged saved unknown is persisted by backend merge');
}
{
  const api=await create();api.addAvailabilityBlocks([block('sent')]);
  const candidate={coachId,openSlots:[],blockedExceptions:wire(api.readScheduleState().blockedExceptions),config:plain(api.getSchedulingConfig(coachId))};
  const token=captured(api,'later',candidate),next=confirmed(base,candidate);
  const before=api.readScheduleState();assert.equal(api.confirmServiceAvailabilityPublication(token,{ok:false}).reason,'unconfirmed');assert.strictEqual(api.readScheduleState(),before);
  api.addAvailabilityBlocks([block('later')]);api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:12});
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('later',next)).availabilityDirty,true);
  assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,12);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,0);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.deepEqual(plain(api.readScheduleState().blockedExceptions),next.blockedExceptions);
  assert.equal(api.readAvailabilityChanges().dirty,false,'Undo removes only post-submit work');
}
{
  const api=await create();
  api.fixture.recordAvailability();api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),unknown:{unsent:true}});
  api.fixture.addLock({coachId,date:'2035-01-08',start:'11:00',end:'12:00',location:'Rink'});
  const candidate={coachId,openSlots:[],config:plain(api.getSchedulingConfig(coachId))};delete candidate.config.unknown;
  const token=captured(api,'config-partial',candidate),next=confirmed(base,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('config-partial',next)).availabilityDirty,true);
  assert.deepEqual(plain(api.readScheduleState().scheduling.configs[coachId].unknown),{unsent:true});
  assert.equal(api.readScheduleState().scheduling.locks.length,1,'omitted planning key remains draft');
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readScheduleState().scheduling.locks.length,0);
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false);
}
{
  const api=await create();api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),travelBuffer:45});
  const candidate={coachId,openSlots:[],config:{...plain(api.getSchedulingConfig(coachId)),travelBuffer:20}};
  const token=captured(api,'different-config',candidate),next=confirmed(base,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('different-config',next)).availabilityDirty,true);
  assert.equal(api.getSchedulingConfig(coachId).travelBuffer,45,'genuinely different config is not normalized away');
}
{
  const data=plain(base);
  data.slots=[{id:'past',coachId,date:'2000-01-01',start:'09:00',end:'10:00',location:'Rink',booked:false,unknown:'past'}, {id:'started',coachId,date:'2035-01-08',start:'08:00',end:'10:00',location:'Rink',booked:false}, {id:'foreign',coachId:'other',date:'2035-01-08',start:'08:00',end:'10:00',location:'Rink',booked:false}, {id:'booked',coachId,date:'2035-01-08',start:'10:00',end:'11:00',location:'Rink',booked:true,status:'Booked',lessonPrice:77.77,unknown:{keep:true}}];
  data.blockedExceptions=[block('past-block',{date:'2000-01-01'}),block('foreign-block',{coachId:'other'})];
  data.scheduling.locks=[{id:'past-lock',coachId,date:'2000-01-01',start:'09:00',end:'10:00'},{id:'foreign-lock',coachId:'other',date:'2035-01-08',start:'09:00',end:'10:00'}];
  const api=await create(data),candidate={coachId,openSlots:[],blockedExceptions:[],planning:{locks:[]}};
  const token=captured(api,'future-only',candidate),snapshot=JSON.stringify(data);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('future-only',data)).availabilityDirty,false,'future-only omission does not invent duplicate immutable facts or edits');
  assert.deepEqual(plain(api.readScheduleState().slots),plain(api.readScheduleState().publishedSlots));
  assert.equal(api.readScheduleState().slots.length,4);assert.equal(api.readScheduleState().blockedExceptions.length,2);
  assert.equal(JSON.stringify(data),snapshot,'confirmed projection is not mutated');
}
{
  const api=await create(),scope={mode:'dates',start:'2035-01-08',end:'2035-01-08'};
  api.applyOpenAvailabilityPlan(coachId,{removed:[],added:[{date:scope.start,start:'11:00',end:'12:00',location:'Rink'}]},scope);
  const sentRow=plain(api.readScheduleState().slots[0]);
  const openSlots=[Object.fromEntries(['id','date','start','end','location','note'].map(key=>[key,sentRow[key]]))];
  const candidate={coachId,openSlots,planning:{dateOverrides:plain(api.readScheduleState().scheduling.dateOverrides)}};
  const token=captured(api,'open-derived',candidate),next=plain(base);
  next.slots=openSlots.map(row=>({...row,coachId,booked:false,availabilityLocation:row.location}));
  next.scheduling.dateOverrides=plain(candidate.planning.dateOverrides);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('open-derived',next)).availabilityDirty,false,'actual range factory display defaults follow server supply after sparse DTO ack');
  assert.equal(api.undoAvailabilityDraft().reason,'empty');
}
{
  const data=plain(base);data.slots=[{id:'unknown-new',coachId,date:'2035-01-08',start:'11:00',end:'12:00',location:'Rink',booked:false,unknown:'saved'}];
  const api=await create(data),scope={mode:'dates',start:'2035-01-08',end:'2035-01-08'};
  api.applyOpenAvailabilityPlan(coachId,{removed:[],added:[{date:scope.start,start:'13:00',end:'14:00',location:'Rink'}]},scope);
  const added=plain(api.readScheduleState().slots.find(row=>row.start==='13:00'));
  const candidate={coachId,openSlots:[{id:'unknown-new',date:'2035-01-08',start:'11:00',end:'12:00',location:'Rink'}]};
  const token=captured(api,'open-omitted',candidate),next=plain(data);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('open-omitted',next)).availabilityDirty,true,'new omitted row is not captured as submitted');
  assert(api.readScheduleState().slots.some(row=>row.id===added.id));
  assert.equal(api.readScheduleState().slots.find(row=>row.id==='unknown-new').unknown,'saved');
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readAvailabilityChanges().dirty,false);
}
{
  const data=plain(base);data.blockedExceptions=[block('existing',{reason:'saved reason',location:'Unavailable',unknown:{saved:true}})];
  const api=await create(data);api.fixture.removeBlock('existing');api.addAvailabilityBlocks([block('existing',{reason:'unsent new reason',unknown:{saved:true}})]);
  const sent=wire(api.readScheduleState().blockedExceptions);delete sent[0].reason;
  const candidate={coachId,openSlots:[],blockedExceptions:sent},token=captured(api,'reason-not-sent',candidate),next=confirmed(data,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('reason-not-sent',next)).availabilityDirty,true);
  assert.equal(api.readScheduleState().blockedExceptions[0].reason,'unsent new reason');
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.readScheduleState().blockedExceptions[0].reason,'saved reason');
  assert.equal(api.readAvailabilityChanges().dirty,false,'Undo must not delete an acknowledged existing block');
}
{
  const data=plain(base);data.blockedExceptions=[block('existing',{location:'Unavailable'})];
  const api=await create(data),candidate={coachId,openSlots:[],blockedExceptions:wire(data.blockedExceptions)};
  const token=captured(api,'reason-later',candidate),next=confirmed(data,candidate);
  api.fixture.removeBlock('existing');api.addAvailabilityBlocks([block('existing',{reason:'typed after Save'})]);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('reason-later',next)).availabilityDirty,true);
  assert.equal(api.readScheduleState().blockedExceptions[0].reason,'typed after Save');
  assert.equal(api.undoAvailabilityDraft().ok,true);assert.equal(api.undoAvailabilityDraft().ok,true);
  assert.equal(api.readScheduleState().blockedExceptions[0].reason,'不可预约时间');assert.equal(api.readAvailabilityChanges().dirty,false);
  assert.equal(api.receiveServiceProjection({actorId,revision:3,data:next}).ok,true);
  const held=api.readScheduleState();assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('reason-later',next)).reason,'stale');assert.strictEqual(api.readScheduleState(),held);
}
for (const raw of [undefined,{workHoursSource:'availability',locations:[{name:'Rink',windows:[{days:[1],start:'08:00',end:'18:00'}]}]}]) {
  const data=plain(base);data.scheduling.configs=raw?{[coachId]:raw}:{};
  const api=await create(data),candidate={coachId,openSlots:[],config:plain(api.getSchedulingConfig(coachId))};
  const token=captured(api,'defaults',candidate),next=confirmed(data,candidate);
  assert.equal(api.confirmServiceAvailabilityPublication(token,receipt('defaults',next)).availabilityDirty,false,'first/default-normalized config publication acknowledges the effective view without inventing edits');
}
console.log('Selective availability ack PASS (synthetic service projections, no HTTP): 13 rows + sparse derived fields, reason sent/unsent, old/new unknown, config windows normalization/differences, partial planning/config, failed/duplicate/stale/foreign ack, post-submit edits and selective Undo, immutable omitted facts, input isolation.');
