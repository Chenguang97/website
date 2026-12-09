import assert from 'node:assert/strict';import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { setup, now } from './product-domain-support/fixture.mjs';
import { buildCoachAvailabilityPayload } from '../js/coach/availability/service-payload.js';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`
import {connectServiceSource} from './js/core/config.js';
export async function mount(packet){connectServiceSource({readContext:()=>({mode:'service',service:true,user:packet.user}),readSession:()=>({user:packet.user}),readBootstrap:()=>packet,readPublicCoachProfiles:()=>[]});return {...await import('./js/core/state.js'),...await import('./js/core/availability-operations.js'),...await import('./js/core/scheduling-rules.js')};}
`},bundle:true,write:false,format:'iife',globalName:'scopeOwner'})).outputFiles[0].text;
const dom=new JSDOM('',{url:'https://long-owner.test',runScripts:'outside-only',beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T15:00:00Z']));}};}});
try{
 const f=setup({slots:['2035-01-08','2035-01-15'].map((date,i)=>({id:`repeat-${i}`,coachId:'coach1',date,start:'09:07',end:'12:13',location:'Zoom',booked:false,note:'legacy',unknown:{keep:true}}))});
 const user=f.store.findUserById('c1'),w=dom.window;w.eval(code);const a=await w.scopeOwner.mount(f.service.bootstrap(user,now));
 const plain=value=>JSON.parse(JSON.stringify(value));const before=JSON.stringify(a.readScheduleState());assert.equal(a.readCoachAvailabilityScope('coach1'),null);assert.equal(JSON.stringify(a.readScheduleState()),before);
 const long={mode:'weekly',start:'2035-01-08',end:null};const changed=a.changeCoachAvailabilityScope('coach1',long);assert(changed.ok&&changed.patternApplied);
 assert.equal(a.fixture.inspect().undoStack.filter(r=>r.type==='availability').length,1);assert.equal(a.readCoachAvailabilityScope('coach1','published'),null);
 assert(a.getCoachUnderlyingAvailability('coach1','2045-01-09','2045-01-09').length);assert.equal(a.getCoachUnderlyingAvailability('coach1','2045-01-09','2045-01-09','published').length,0);
 const noChange=JSON.stringify(a.readScheduleState());assert.equal(a.changeCoachAvailabilityScope('coach1',long).changed,false);assert.equal(JSON.stringify(a.readScheduleState()),noChange);
 assert(a.undoAvailabilityDraft().ok);assert.equal(a.readCoachAvailabilityScope('coach1'),null);assert(a.redoAvailabilityDraft().ok);
 const far='2045-01-09',farCut={date:far,start:'09:17',end:'10:13'};
 assert(!a.readScheduleState().slots.some(row=>row.date===far));const copyBefore=JSON.stringify(a.readScheduleState());
 const clipboard=a.copyCoachAvailabilitySelection('coach1',[farCut]);assert(clipboard.ok);assert.equal(clipboard.clipboard.ranges.length,1);assert.equal(clipboard.clipboard.ranges[0].start,farCut.start);assert.equal(clipboard.clipboard.ranges[0].end,farCut.end);assert.equal(clipboard.clipboard.ranges[0].location,'Zoom');assert.equal(JSON.stringify(a.readScheduleState()),copyBefore);
 assert(a.editCoachCalendarAvailability('coach1',{kind:'paste',clipboard:clipboard.clipboard,target:{date:'2045-01-10',start:'10:00'},scope:{mode:'dates',start:'2045-01-10',end:'2045-01-10'}}).ok);assert(a.undoAvailabilityDraft().ok);assert(!a.readScheduleState().slots.some(row=>row.date==='2045-01-10'));
 assert(a.editCoachCalendarAvailability('coach1',{kind:'delete',mode:'once',ranges:[farCut]}).ok);assert(!a.readScheduleState().slots.some(row=>row.date===far),'Read projections must not be persisted by deletion');
 assert(a.undoAvailabilityDraft().ok);assert(!a.readScheduleState().scheduling.dateOverrides.some(row=>row.date===far));assert(a.redoAvailabilityDraft().ok);
 const wire=()=>({...buildCoachAvailabilityPayload(a.readScheduleState(),'coach1',a.readScheduleState().scheduling.configs.coach1,{today:'2035-01-01',now:new Date('2035-01-01T08:00:00')}),editingScope:plain(a.readCoachAvailabilityScope('coach1'))});
 const payload=wire(),ownerBeforeFailure=JSON.stringify(a.readScheduleState()),storeBefore=f.store.readWorkspace();
 assert.throws(()=>f.command('c1','publish-availability',{...payload,editingScope:{mode:'dates',start:'2035-01-08',end:null}}),e=>e.code==='invalid-scope');assert.deepEqual(f.store.readWorkspace(),storeBefore);assert.equal(JSON.stringify(a.readScheduleState()),ownerBeforeFailure);
 const capture=a.captureServiceAvailabilityPublication({coachId:'coach1',commandId:'scope-long',candidate:payload});assert(capture.ok);
 const finite={...long,end:'2035-01-10'};assert(a.changeCoachAvailabilityScope('coach1',finite).ok);
 const request={id:'scope-long',expectedRevision:storeBefore.revision,type:'publish-availability',payload};const first=f.service.execute(user,request,now),receipt=f.service.execute(user,request,now);assert.equal(receipt.revision,first.revision);
 const accepted=a.confirmServiceAvailabilityPublication(capture.submission,{ok:true,commandId:'scope-long',actorId:user.id,ackRevision:receipt.revision,revision:receipt.revision,sequence:receipt.revision+1,data:receipt.data});assert(accepted.ok);assert(accepted.availabilityDirty,'Late ACK must not save later scope edits');
 assert(!f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',date:far},now).slots.some(row=>row.start<farCut.end&&row.end>farCut.start));assert(f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',date:'2045-01-16'},now).slots.length>0,'Once deletion must leave next week open');
 assert.deepEqual(plain(a.readCoachAvailabilityScope('coach1')),finite);assert.equal(a.readCoachAvailabilityScope('coach1','published').end,null);
 assert(!a.readScheduleState().scheduling.templates.some(t=>t.effectiveFrom==='2035-01-11'),'Explicit lifetime shrink must not keep an automatic right tail');
 const finitePayload=wire();const cap2=a.captureServiceAvailabilityPublication({coachId:'coach1',commandId:'scope-finite',candidate:finitePayload});assert(cap2.ok);
 const final=f.command('c1','publish-availability',finitePayload,{id:'scope-finite'});
 const ack2=a.confirmServiceAvailabilityPublication(cap2.submission,{ok:true,commandId:'scope-finite',actorId:user.id,ackRevision:final.revision,revision:final.revision,sequence:final.revision+2,data:final.data});assert(ack2.ok);assert.equal(ack2.availabilityDirty,false);
 assert.equal(f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',date:'2045-01-09'},now).slots.length,0);
 assert.equal(f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',date:'2035-01-15'},now).slots.length,0,'Already materialized reliable weekly source also expires');
 assert(a.changeCoachAvailabilityScope('coach1',long).ok);assert(a.cancelAvailabilityDraft().ok);assert.deepEqual(plain(a.readCoachAvailabilityScope('coach1')),finite);
 assert.equal(a.changeCoachAvailabilityScope('coach1',{mode:'dates',start:'2035-01-08',end:null}).reason,'scope');
 // Multiple eras without metadata must not silently select a future long rule.
 a.fixture.installDraftPlanning({...a.readScheduleState().scheduling,editingScopes:{},templates:[{id:'old',coachId:'coach1',effectiveFrom:'2035-01-08',effectiveUntil:'2035-02-01',workWeek:[]},{id:'future',coachId:'coach1',effectiveFrom:'2036-01-01',effectiveUntil:null,workWeek:[]}]});assert.equal(a.readCoachAvailabilityScope('coach1'),null);
 console.log('Long-term owner PASS: reliable materialized inference, one-step draft/no-op/undo/redo/cancel, no automatic conversion, strict scopes, failed save purity, real late ACK/retry, finite cutoff without tail including cached supply, ambiguous legacy recovery. NO TCP.');
}finally{dom.window.close();}
