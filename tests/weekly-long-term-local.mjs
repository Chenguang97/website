import assert from 'node:assert/strict';import { JSDOM } from 'jsdom';import { build } from './fixtures/owner-build.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export * from './js/core/state.js';export * from './js/core/availability-operations.js';export * from './js/core/scheduling-rules.js';export * from './js/core/bookings.js';export * from './js/student/queries.js';`},bundle:true,write:false,format:'iife',globalName:'localWeekly'})).outputFiles[0].text;
const create=(storage={})=>{const dom=new JSDOM('',{url:'https://weekly-local.test',runScripts:'outside-only',beforeParse(w){const D=w.Date;w.Date=class extends D{constructor(...args){super(...(args.length?args:['2035-01-01T08:00:00']));}};for(const [key,value]of Object.entries(storage))w.localStorage.setItem(key,value);}});dom.window.eval(code);return dom;};
let dom=create();
try{
 const a=dom.window.localWeekly;const planning={configs:{},templates:[],dateOverrides:[],locks:[],blocks:[],suggestions:[],generatedConfigFingerprints:{},unknown:{keep:true}};
 const slots=['2035-01-08','2035-01-15'].map((date,i)=>({id:`local-${i}`,coachId:'maya',date,start:'09:07',end:'12:13',location:'Zoom',booked:false,unknown:{keep:true}}));
 a.receivePublishedSchedule({slots,scheduling:planning,blockedExceptions:[]});a.fixture.installDraftSlots(slots);a.fixture.installDraftPlanning(planning);a.fixture.clearHistory();
 const scope={mode:'weekly',start:'2035-01-08',end:null};assert(a.changeCoachAvailabilityScope('maya',scope).patternApplied);assert.equal(a.readCoachAvailabilityScope('maya','published'),null);
 const set=dom.window.Storage.prototype.setItem;dom.window.Storage.prototype.setItem=()=>{throw Error('quota');};assert(!a.publishAvailabilityDraft().ok);assert(a.readAvailabilityHistory().canUndo);assert.equal(a.readCoachAvailabilityScope('maya').end,null);dom.window.Storage.prototype.setItem=set;
 assert(a.publishAvailabilityDraft().ok);const storage={...dom.window.localStorage};dom.window.close();dom=create(storage);const b=dom.window.localWeekly;
 assert.equal(b.readCoachAvailabilityScope('maya').end,null);assert.deepEqual(JSON.parse(JSON.stringify(b.readScheduleState().scheduling.unknown)),{keep:true});
 const selection={from:'2045-01-09',until:'2045-01-10',last:'2045-01-09',date:'2045-01-09',coaches:new Set(['maya']),rinks:new Set(['Zoom']),duration:null};
 const view=b.getStudentAvailability(selection);assert(view.week.length>0,'Static student reads bounded published template supply');
 const source=view.week[0];assert(source.id.startsWith('weekly-'));assert(b.getStudentSlotOptions([source.id],null).length>0);
 const lesson=b.getBookingLessonOptions('maya')[0];let booked=b.bookLesson({slotId:source.id,lessonId:lesson.id,student:{name:'Local student'}});if(!booked.ok){assert.equal(booked.reason,'stale','Only the existing local storage refresh handshake may require a retry');booked=b.bookLesson({slotId:source.id,lessonId:lesson.id,student:{name:'Local student'}});}assert(booked.ok,booked.message);
 let booking=booked.booking;assert(b.readScheduleState().publishedSlots.some(row=>row.id===booking.id&&row.booked));
 assert(b.cancelBooking(booking.id,{role:'student',name:'Local student'}).ok);const cancelledBefore=JSON.stringify(b.readScheduleState().publishedSlots.find(row=>row.id===booking.id));
 const renewedSource=b.getStudentAvailability(selection).week[0];const rebooked=b.bookLesson({slotId:renewedSource.id,lessonId:lesson.id,student:{name:'Local second booking'}});assert(rebooked.ok,rebooked.message);
 assert.equal(JSON.stringify(b.readScheduleState().publishedSlots.find(row=>row.id===booking.id)),cancelledBefore,'Rebooking a derived source must never overwrite canceled booking history');assert.notEqual(rebooked.booking.id,booking.id);booking=rebooked.booking;

 assert(b.editCoachCalendarAvailability('maya',{kind:'delete',mode:'weekly-from',ranges:[{date:'2045-01-09',start:'09:07',end:'10:07'}]}).ok);assert(b.publishAvailabilityDraft().ok);
 assert(b.cancelBooking(booking.id,{role:'student',name:'Local student'}).ok);
 assert(!b.getStudentAvailability(selection).week.some(row=>row.start<'10:07'&&row.end>'09:07'));
 const finite={...scope,end:'2036-01-01'};assert(b.changeCoachAvailabilityScope('maya',finite).ok);assert(b.publishAvailabilityDraft().ok);assert.equal(b.getStudentAvailability(selection).week.length,0);
 // Unreliable one-off supply isn't a weekly rule and never disappears merely
 // because an editor chose a finite context.
 const isolated={id:'single',coachId:'maya',date:'2046-01-10',start:'09:00',end:'10:00',location:'Zoom',booked:false,unknown:{oneoff:true}};
 b.receivePublishedSchedule({slots:[isolated],scheduling:planning,blockedExceptions:[]});b.fixture.installDraftSlots([isolated]);b.fixture.installDraftPlanning(planning);
 const result=b.changeCoachAvailabilityScope('maya',{mode:'weekly',start:'2035-01-08',end:'2035-02-01'});assert(result.ok&&!result.patternApplied);assert.equal(b.readScheduleState().scheduling.templates.length,0);assert.deepEqual(JSON.parse(JSON.stringify(b.readScheduleState().slots)),[isolated]);
 console.log('Long-term local PASS: reliable adopted source, draft/save quota retry/reload, static bounded student reads/options/real local booking, weekly close/cancel, finite expiry, unreliable one-off preservation.');
}finally{dom.window.close();}
