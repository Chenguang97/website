import assert from 'node:assert/strict';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM } from 'jsdom';
import { setup, now, date } from './product-domain-support/fixture.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`
import {connectServiceSource} from './js/core/config.js';
export async function mount(packet){connectServiceSource({readContext:()=>({mode:'service',service:true,user:packet.user}),readSession:()=>({user:packet.user}),readBootstrap:()=>packet,readPublicCoachProfiles:()=>[]});return {...await import('./js/core/state.js'),...await import('./js/core/availability-operations.js')};}
`},bundle:true,write:false,format:'iife',globalName:'ackTest'})).outputFiles[0].text;
let instant='2035-01-01T15:00:00Z';
const dom=new JSDOM('',{url:'https://ack.test/coach/',runScripts:'outside-only',beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:[instant]));}};}});
try {
 const f=setup(),user=f.store.findUserById('c1'),w=dom.window;w.eval(code);
 const packet=f.service.bootstrap(user,now),a=await w.ackTest.mount(packet);
 const wire=()=>{const s=a.readScheduleState();return {coachId:'coach1',openSlots:s.slots.filter(r=>!r.booked&&r.coachId==='coach1'&&(instant.startsWith('2035-01-01')||r.date>'2035-01-08'||r.date==='2035-01-08'&&r.start>='09:30')).map(({id,date,start,end,location,note})=>({id,date,start,end,location,note})),planning:{dateOverrides:s.scheduling.dateOverrides.filter(r=>r.coachId==='coach1')}};};
 async function publish(key){const payload=wire();const capture=a.captureServiceAvailabilityPublication({coachId:'coach1',commandId:key,candidate:payload});assert(capture.ok);const receipt=f.service.execute(user,{id:key,expectedRevision:f.store.readWorkspace().revision,type:'publish-availability',payload},new Date(instant));const result=a.confirmServiceAvailabilityPublication(capture.submission,{ok:true,commandId:key,actorId:user.id,ackRevision:receipt.revision,revision:receipt.revision,sequence:receipt.revision+1,data:receipt.data});assert(result.ok);return result;}
 assert(a.editCoachCalendarAvailability('coach1',{kind:'delete',mode:'once',ranges:[{date,start:'10:07',end:'11:13'}]}).ok);
 const first=await publish('close-1');assert.equal(first.availabilityDirty,false,'Actual backend metadata inheritance must be truthfully ACKed');
 assert(a.readScheduleState().slots.filter(r=>!r.booked).every(r=>r.unknown?.keep===true));
 instant='2035-01-08T16:30:00Z';
 assert(a.editCoachCalendarAvailability('coach1',{kind:'delete',mode:'once',ranges:[{date,start:'09:45',end:'10:00'}]}).ok);
 assert.equal((await publish('started-tail')).availabilityDirty,false,'Future-only wire confirms untouched earlier fragments only from actual matching facts');
 assert.equal(new Set(f.store.readWorkspace().data.slots.map(r=>r.id)).size,f.store.readWorkspace().data.slots.length);
 assert(a.editCoachCalendarAvailability('coach1',{kind:'delete',mode:'once',ranges:[{date,start:'12:07',end:'13:13'}]}).ok);
 const changed=JSON.parse(JSON.stringify(a.readScheduleState().slots));changed.find(r=>!r.booked).unsentUnknown={later:true};a.fixture.installDraftSlots(changed);
 const second=await publish('close-2');assert.equal(second.availabilityDirty,true,'Unsent metadata must never be fake-ACKed');
 assert(a.readScheduleState().slots.some(r=>r.unsentUnknown?.later));
 console.log('Calendar service ACK PASS: actual backend command + real owner, closure fragment unknown metadata clean only on confirmed equality; unsent unknown stays dirty (memory store/jsdom, NO TCP).');
} finally {dom.window.close();}
