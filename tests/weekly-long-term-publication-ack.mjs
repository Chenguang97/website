import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { setup, users, now } from './product-domain-support/fixture.mjs';
import { openProductStore } from '../server/product/store.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { slotSort } from '../js/domain/scheduling.mjs';
import { buildCoachAvailabilityPayload } from '../js/coach/availability/service-payload.js';
const plain = value => JSON.parse(JSON.stringify(value));
const code = (await build({stdin:{resolveDir:process.cwd(),contents:`
 import {connectServiceSource} from './js/core/config.js';
 export async function mount(packet){connectServiceSource({readContext:()=>({mode:'service',service:true,user:packet.user}),readSession:()=>({user:packet.user}),readBootstrap:()=>packet,readPublicCoachProfiles:()=>[]});return {...await import('./js/core/state.js'),...await import('./js/core/availability-operations.js')};}
`},bundle:true,write:false,format:'iife',globalName:'weeklyAck'})).outputFiles[0].text;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'weekly-ack-'));
const store=openProductStore({databasePath:path.join(dir,'test.sqlite')});
const passwordHash=await hashPassword('SyntheticWeeklyAck!');
try {
 for(const user of users)store.createUser({...user,passwordHash});
 const data=setup({slots:['2035-01-08','2035-01-15','2035-01-22'].map((date,index)=>({id:`old-${index}`,coachId:'coach1',date,start:'09:00',end:'12:00',location:'Zoom',note:'saved',unknown:{keep:true},booked:false}))}).store.readWorkspace().data;
 store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));
 const service=createDomainService({store});let serial=0;
 const run=(actor,type,payload,id=`command-${++serial}`)=>service.execute(store.findUserById(actor),{id,type,payload,expectedRevision:store.readWorkspace().revision},now);
 const bookingId=run('s1','book',{slotId:'old-1',start:'10:00',lessonId:'l30'}).result.bookingId;
 const initialBookedData=store.readWorkspace().data;
 const booked=JSON.stringify(initialBookedData.slots.find(row=>row.id===bookingId));
 for(const variation of ['clean','sparse-cache','unsent','later','incomplete-receipt','changed-receipt-range','invalid-weekday','forged-source','later-source','changed-receipt-rule']) {
  store.transaction(()=>store.writeWorkspace({expectedRevision:store.readWorkspace().revision,data:initialBookedData}));
  const dom=new JSDOM('',{url:'https://weekly-ack.test',runScripts:'outside-only',beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T15:00:00Z']));}};}});
  try {
   dom.window.eval(code);const user=store.findUserById('c1'),a=await dom.window.weeklyAck.mount(service.bootstrap(user,now));
   const scope={mode:'weekly',start:'2035-01-08',end:'2035-01-22'};
   assert(a.changeCoachAvailabilityScope('coach1',scope).ok);
   const clip=a.copyCoachAvailabilitySelection('coach1',[{date:scope.start,start:'09:07',end:'09:27'},{date:scope.start,start:'11:07',end:'11:27'}]);assert(clip.ok);
   assert(a.editCoachCalendarAvailability('coach1',{kind:'paste',clipboard:clip.clipboard,target:{date:'2035-01-09',start:'13:07'},scope}).ok);
   assert(a.undoAvailabilityDraft().ok);assert(a.redoAvailabilityDraft().ok);
   assert(a.editCoachCalendarAvailability('coach1',{kind:'draw',ranges:[{date:'2035-01-10',start:'14:00',end:'15:00',location:'Zoom'}],scope}).ok);
   assert(a.editCoachCalendarAvailability('coach1',{kind:'delete',mode:'once',ranges:[{date:'2035-01-10',start:'14:15',end:'14:30'}]}).ok);
   assert(a.undoAvailabilityDraft().ok);assert(a.redoAvailabilityDraft().ok);
   // Actual profile receipt rebases the availability draft before its own Save.
   const profile=plain(a.readProfileState('coach1').saved),profileId=`profile-${variation}`;
   const pc=a.captureServiceProfilePublication({coachId:'coach1',commandId:profileId,candidate:{profile}});assert(pc.ok);
   const pr=run('c1','save-profile',{profile},profileId);
   assert(a.confirmServiceProfilePublication(pc.submission,{ok:true,actorId:user.id,commandId:profileId,ackRevision:pr.revision,revision:pr.revision,data:pr.data}).ok);
   if(variation==='sparse-cache') {
    a.fixture.installDraftSlots(a.readScheduleState().slots.filter(row=>row.booked||row.date!=='2035-01-15'));
   }
   const tamper = (key, value) => {
    const source = a.readScheduleState().slots.find(row=>!row.booked&&row.weeklyTemplateId);
    a.fixture.installDraftSlots(a.readScheduleState().slots.map(row=>row.id===source.id?{...row,[key]:value}:row));
    return source.id;
   };
   let tamperedId;
   if(variation==='unsent') { a.fixture.recordAvailability();tamperedId=tamper('privateUnsent',{keep:'not on wire'}); }
   if(variation==='invalid-weekday') tamperedId=tamper('weekday',99);
   if(variation==='forged-source') tamperedId=tamper('weeklyTemplateId','forged-unsubmitted-source');
   const payload={...buildCoachAvailabilityPayload(a.readScheduleState(),'coach1',a.readScheduleState().scheduling.configs.coach1,{today:'2035-01-01',now}),editingScope:scope};
   const proofId=a.readScheduleState().slots.find(row=>!row.booked&&row.weeklyTemplateId)?.id;
   const id=`publish-${variation}`,cap=a.captureServiceAvailabilityPublication({coachId:'coach1',commandId:id,candidate:payload});assert(cap.ok);
   if(variation==='later')assert(a.editCoachCalendarAvailability('coach1',{kind:'draw',ranges:[{date:'2035-01-11',start:'16:00',end:'17:00',location:'Zoom'}],scope:{mode:'dates',start:'2035-01-11',end:'2035-01-11'}}).ok);
   if(variation==='later-source')tamperedId=tamper('weeklyTemplateId','later-unsubmitted-source');
   const command={id,type:'publish-availability',payload,expectedRevision:store.readWorkspace().revision};
   const receipt=service.execute(user,command,now);
   assert.deepEqual(service.execute(user,command,now),receipt,'Same-key retry returns the original receipt without another publication');
   const confirmed=plain(receipt.data);
   if(variation==='incomplete-receipt') {
    // A receipt cannot acknowledge a weekly derivation it does not confirm.
    const row=confirmed.slots.find(row=>row.id===proofId);row.weeklyTemplateId='not-the-submitted-template';
   }
   if(variation==='changed-receipt-range')confirmed.slots.find(row=>row.id===proofId).start='09:01';
   if(variation==='changed-receipt-rule')confirmed.scheduling.templates[0].workWeek[0].end='11:59';
   const ack=a.confirmServiceAvailabilityPublication(cap.submission,{ok:true,actorId:user.id,commandId:id,ackRevision:receipt.revision,revision:receipt.revision,data:confirmed});assert(ack.ok);
   if(variation==='clean'||variation==='sparse-cache') {
    if(ack.availabilityDirty) {
     const s=a.readScheduleState(),saved=new Map(s.publishedSlots.map(row=>[row.id,row]));
     console.error(JSON.stringify({variation,differences:s.slots.filter(row=>JSON.stringify(row)!==JSON.stringify(saved.get(row.id))).map(row=>({draft:row,saved:saved.get(row.id)})),missing:s.publishedSlots.filter(row=>!s.slots.some(local=>row.id===local.id))},null,2));
    }
    assert.equal(ack.availabilityDirty,false,'Successful real publication with no later edits must acknowledge all canonical weekly cache/default derivations');
    if(variation==='sparse-cache') {
     assert.equal(a.readScheduleState().slots.filter(row=>!row.booked&&row.date==='2035-01-15').length,0,'Publishing editor metadata cannot materialize missing cache rows');
     const beforeQuery=store.readWorkspace();
     assert(service.availability(store.findUserById('s1'),{coachId:'coach1',date:'2035-01-15'},now).slots.length>0,'Real weekly rules still provide query supply without publish-time conversion');
     assert.deepEqual(store.readWorkspace(),beforeQuery,'Query remains read-only');
    }
    assert.deepEqual(plain(a.readScheduleState().slots),plain(a.readScheduleState().publishedSlots).sort(slotSort));
    assert.equal(a.undoAvailabilityDraft().reason,'empty','Confirmed fields cannot be undone by pre-submit history');
    assert(a.receiveServiceProjection({...service.bootstrap(user,now),actorId:user.id}).ok);assert.equal(a.readAvailabilityChanges().dirty,false);
   } else {
    assert.equal(ack.availabilityDirty,true,variation+' must remain dirty');
    if(variation==='unsent') {
     assert(a.readScheduleState().slots.some(row=>row.privateUnsent?.keep==='not on wire'));
     assert(a.undoAvailabilityDraft().ok);assert.equal(a.readAvailabilityChanges().dirty,false,'Partial ACK history restores only genuinely unsent unknown');
    }
    if(variation==='invalid-weekday')assert.equal(a.readScheduleState().slots.find(row=>row.id===tamperedId).weekday,99);
    if(variation==='forged-source'||variation==='later-source')assert.equal(a.readScheduleState().slots.find(row=>row.id===tamperedId).weeklyTemplateId,variation==='forged-source'?'forged-unsubmitted-source':'later-unsubmitted-source');
    else if(variation==='later') {assert(a.undoAvailabilityDraft().ok);assert.equal(a.readAvailabilityChanges().dirty,false,'Undo removes only post-submit edit');}
   }
   assert.equal(JSON.stringify(a.readScheduleState().slots.find(row=>row.id===bookingId)),booked,'Booking identity/contact/price/unknown must remain byte-identical');
   assert.equal(JSON.stringify(store.readWorkspace().data.slots.find(row=>row.id===bookingId)),booked);
  } finally {dom.window.close();}
 }
 console.log('Weekly mixed publication ACK PASS: real SQLite dispatch + owner, profile receipt, scope/paste/undo/redo/draw/closure, clean and refresh, unsent unknown/later edits, history and booking protection. NO TCP.');
} finally {store.close();fs.rmSync(dir,{recursive:true,force:true});}
