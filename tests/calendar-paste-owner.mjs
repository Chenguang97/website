import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { underlyingAvailabilityTimetable } from '../js/domain/availability-timetable.mjs';
import { setup, now, date } from './product-domain-support/fixture.mjs';
import { buildCoachAvailabilityPayload } from '../js/coach/availability/service-payload.js';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`
import {connectServiceSource} from './js/core/config.js';
export async function mount(packet){connectServiceSource({readContext:()=>({mode:'service',service:true,user:packet.user}),readSession:()=>({user:packet.user}),readBootstrap:()=>packet,readPublicCoachProfiles:()=>[]});return {...await import('./js/core/state.js'),...await import('./js/core/availability-operations.js')};}
`},bundle:true,write:false,format:'iife',globalName:'pasteOwner'})).outputFiles[0].text;
const dom=new JSDOM('',{url:'https://paste-owner.test',runScripts:'outside-only',beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T15:00:00Z']));}};}});
try{
 const f=setup();
 const contentBooking=f.command('s1','book',{slotId:'open1',start:'11:00',lessonId:'l30'}).result.bookingId;
 const firstSource=f.store.readWorkspace().data.slots.find(r=>r.coachId==='coach1'&&!r.booked&&r.start<='10:00'&&r.end>'10:00');
 const blankBooking=f.command('s2','book',{slotId:firstSource.id,start:'10:00',lessonId:'l30'}).result.bookingId;
 const originals=f.store.readWorkspace().data.slots.filter(r=>r.id===contentBooking||r.id===blankBooking);
 const user=f.store.findUserById('c1'),w=dom.window;w.eval(code);const a=await w.pasteOwner.mount(f.service.bootstrap(user,now));
 const initial=JSON.stringify(a.readScheduleState());
 const clipboard=a.copyCoachAvailabilitySelection('coach1',[{date,start:'08:00',end:'09:30'}]).clipboard;
 assert.deepEqual(JSON.parse(JSON.stringify(clipboard.footprint)),[{date,start:'08:00',end:'09:30'}]);
 // Copy includes a leading blank hour, then source supply.
 const command={kind:'paste',clipboard,target:{date,start:'10:00'},scope:{mode:'dates',start:date,end:date}};
 const first=a.editCoachCalendarAvailability('coach1',command,{preflight:true});assert(first.ok);assert.equal(JSON.stringify(a.readScheduleState()),initial);
 assert(a.editCoachCalendarAvailability('coach1',command,{basis:first.basis}).ok);
 const fullEdited=JSON.stringify(a.readScheduleState());assert.equal(a.editCoachCalendarAvailability('coach1',command).changed,false);assert.equal(JSON.stringify(a.readScheduleState()),fullEdited);
 const edited=JSON.stringify(a.readScheduleState().slots);assert.equal(a.fixture.inspect().undoStack.filter(r=>r.type==='availability').length,1);
 assert(!a.readScheduleState().slots.some(r=>!r.booked&&r.coachId==='coach1'&&r.start<'11:00'&&r.end>'10:00'));
 assert(a.undoAvailabilityDraft().ok);const {revision:initialRevision,...initialFacts}=JSON.parse(initial);const {revision:restoredRevision,...restoredFacts}=JSON.parse(JSON.stringify(a.readScheduleState()));assert.deepEqual(restoredFacts,initialFacts);assert(restoredRevision>initialRevision);
 assert(a.copyCoachAvailabilitySelection('coach1',[{date,start:'08:00',end:'08:30'}]).ok);assert(a.readAvailabilityHistory().canRedo);
 assert(a.redoAvailabilityDraft().ok);assert.equal(JSON.stringify(a.readScheduleState().slots),edited);
 assert.equal(a.editCoachCalendarAvailability('coach1',command,{basis:first.basis}).reason,'stale');assert.equal(JSON.stringify(a.readScheduleState().slots),edited);
 const payload=buildCoachAvailabilityPayload(a.readScheduleState(),'coach1',a.readScheduleState().scheduling.configs.coach1,{today:'2035-01-01',now:new Date('2035-01-01T08:00:00')});
 const capture=a.captureServiceAvailabilityPublication({coachId:'coach1',commandId:'paste-save',candidate:payload});assert(capture.ok);
 // Commit then drop response: real owner must keep its draft/history until ACK.
 const request={id:'paste-save',expectedRevision:f.store.readWorkspace().revision,type:'publish-availability',payload};
 const receipt=f.service.execute(user,request,now);assert(a.readAvailabilityChanges().dirty);assert(a.readAvailabilityHistory().canUndo);
 const retry=f.service.execute(user,request,now);assert.equal(retry.revision,receipt.revision);
 const ack=a.confirmServiceAvailabilityPublication(capture.submission,{ok:true,commandId:'paste-save',actorId:user.id,ackRevision:receipt.revision,revision:retry.revision,sequence:retry.revision+1,data:retry.data});assert(ack.ok);assert.equal(ack.availabilityDirty,false,'True backend inherited unknowns only are clean');
 assert.equal(a.editCoachCalendarAvailability('coach1',command).changed,false,'Same replacement stays a no-op after real ACK');
 assert(a.readScheduleState().slots.filter(r=>!r.booked&&r.coachId==='coach1'&&(r.end<='10:00'||r.start>='11:30')).every(r=>r.unknown.keep));
 for(const booking of originals)assert.deepEqual(JSON.parse(JSON.stringify(a.readScheduleState().slots.find(r=>r.id===booking.id))),booking);
 f.command('s1','cancel-booking',{bookingId:contentBooking});f.command('s2','cancel-booking',{bookingId:blankBooking});
 const packet=f.service.bootstrap(user,now);assert(a.receiveServiceProjection({...packet,actorId:user.id,sequence:packet.revision+10}).ok);
 const latest=JSON.parse(JSON.stringify(a.readScheduleState()));const supply=underlyingAvailabilityTimetable(latest.slots,latest.scheduling,latest.blockedExceptions,'coach1',date,date);
 assert(supply.some(r=>r.start<='11:00'&&r.end>='11:30'),'Copied content returns beneath canceled lesson');assert(!supply.some(r=>r.start<'11:00'&&r.end>'10:00'),'Copied blank does not restore after cancel and projection');
 const blank=a.copyCoachAvailabilitySelection('coach1',[{date,start:'08:00',end:'08:30'}]).clipboard;
 assert(a.editCoachCalendarAvailability('coach1',{kind:'paste',clipboard:blank,target:{date,start:'14:00'}}).ok);
 assert(!a.readAvailabilityHistory().canRedo);
 const blankCommand={kind:'paste',clipboard:blank,target:{date,start:'14:00'}};const blankState=JSON.stringify(a.readScheduleState());assert.equal(a.editCoachCalendarAvailability('coach1',blankCommand).changed,false);assert.equal(JSON.stringify(a.readScheduleState()),blankState);
 assert(a.undoAvailabilityDraft().ok);assert(a.readAvailabilityHistory().canRedo);const noopBefore=JSON.stringify(a.readScheduleState());assert.equal(a.editCoachCalendarAvailability('coach1',command).changed,false);assert.equal(JSON.stringify(a.readScheduleState()),noopBefore);assert(a.readAvailabilityHistory().canRedo);
 assert(a.cancelAvailabilityDraft().ok);assert(!a.readAvailabilityChanges().dirty);
 // An initially empty target needs one persistent instruction; repeats do not.
 const emptyTarget={kind:'paste',clipboard:blank,target:{date:'2035-01-09',start:'14:00'}};
 assert(a.editCoachCalendarAvailability('coach1',emptyTarget).changed);const emptyBefore=JSON.stringify(a.readScheduleState());
 assert.equal(a.editCoachCalendarAvailability('coach1',emptyTarget).changed,false);assert.equal(JSON.stringify(a.readScheduleState()),emptyBefore);
 assert.equal(a.readScheduleState().scheduling.dateOverrides.filter(r=>r.kind==='availability-closure'&&r.date==='2035-01-09').length,1);
 assert(a.undoAvailabilityDraft().ok);assert(a.readAvailabilityHistory().canRedo);const failureBefore=JSON.stringify(a.readScheduleState());
 assert(!a.editCoachCalendarAvailability('coach1',{...emptyTarget,target:{date:'2035-01-09',start:'23:50'}},{preflight:true}).ok);
 assert.equal(JSON.stringify(a.readScheduleState()),failureBefore);assert(a.readAvailabilityHistory().canRedo);
 console.log('Paste owner PASS: one-step history/redo, explicit blank footprint, pure copy/preflight, stale zero writes, commit-response-loss retry/real selective ACK+unknowns and cancel draft (memory domain service/jsdom, NO TCP).');
}finally{dom.window.close();}
