import assert from 'node:assert/strict';
import { setup, now, config } from './product-domain-support/fixture.mjs';
const date='2045-01-09';
const template=(location='Zoom',start='09:07',end='12:13')=>({id:'rules',coachId:'coach1',effectiveFrom:'2035-01-08',effectiveUntil:null,workWeek:[{weekday:0,start,end,location}]});
const make=(cfg=config(),extra={})=>setup({slots:[],scheduling:{configs:{coach1:cfg},templates:[template()]},...extra});
const offers=f=>f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',date},now).slots;
{
 const c=config();c.onlinePreparationMinutes=15;c.workDays[0].start='09:00';const f=make(c);const rows=offers(f);assert(rows.length);assert(rows.every(row=>row.start>='09:15'),'Prep cannot be manufactured before the real work window');
 const before=f.store.readWorkspace();assert.throws(()=>f.command('s1','book',{slotId:rows[0].sourceSlotId,start:'09:07',lessonId:'l30'}),e=>e.code==='online-preparation');assert.deepEqual(f.store.readWorkspace(),before);
 const successful=f.command('s1','book',{slotId:rows[0].sourceSlotId,start:rows[0].start,lessonId:'l30'});assert(successful.result.bookingId);
}
{
 const f=make();const ws=f.store.readWorkspace().data;ws.scheduling.blocks=[{id:'rest',coachId:'coach1',date,start:'09:00',end:'10:00',kind:'rest',source:'manual',locked:true}];
 const blocked=make(config(),{scheduling:ws.scheduling});assert(offers(blocked).every(row=>row.start>='10:00'));
 ws.scheduling.blocks=[];ws.scheduling.dateOverrides=[{id:'lunch',coachId:'coach1',date,kind:'lunch-policy',lunch:{mode:'fixed',start:'09:30',end:'10:30',duration:60}}];
 const lunch=make(config(),{scheduling:ws.scheduling});assert(offers(lunch).every(row=>row.end<='09:30'||row.start>='10:30'));
}
{
 const a={id:'anchor-a',coachId:'coach1',date,start:'09:00',end:'09:30',location:'A',booked:true,status:'Booked',studentUserId:'other',lessonPrice:77};
 const b={...a,id:'anchor-b',location:'B',start:'11:00',end:'11:30'};
 const c=config();const scheduling={configs:{coach1:c},templates:[template('Zoom','09:30','10:30')]};
 const missing=make(c,{slots:[a,b],scheduling});assert.equal(offers(missing).length,0,'No rink-to-Zoom shortcut may erase A-to-B missing route');
 c.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:15}];const sufficient=make(c,{slots:[a,b],scheduling});const rows=offers(sufficient);assert(rows.length>0,'Real continuous A-to-B travel can fit after Zoom');
 const book=sufficient.command('s1','book',{slotId:rows[0].sourceSlotId,start:rows[0].start,lessonId:'l30'});assert(book.result.bookingId);assert.deepEqual(sufficient.store.readWorkspace().data.slots.find(r=>r.id===a.id),a);assert.deepEqual(sufficient.store.readWorkspace().data.slots.find(r=>r.id===b.id),b);
}
{
 const f=make(config(),{scheduling:{configs:{coach1:config()},templates:[template('A')]}});assert.equal(offers(f).length,0,'A real physical lesson requires a matching actual session');
 f.command('a1','admin-import-sessions',{sessions:[{id:'far-session',rinkId:'rink-a',date,start:'09:00',end:'13:00',active:true,price:15}]});assert(offers(f).length>0);
 f.command('a1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'suspended'});assert.equal(offers(f).length,0);
}
{
 const single={id:'one-off',coachId:'coach1',date,start:'14:00',end:'15:00',location:'Zoom',booked:false,note:'independent',unknown:{keep:true}};
 const f=setup({slots:[single]});f.command('c1','publish-availability',{openSlots:[{id:single.id,date,start:single.start,end:single.end,location:'Zoom',note:single.note}],editingScope:{mode:'weekly',start:'2035-01-08',end:'2035-02-01'}});
 assert.deepEqual(f.store.readWorkspace().data.slots,[singleWithCanonical(single)]);assert(offers(f).length>0,'Finite editing context alone cannot hide a future one-off');
 const before=f.store.readWorkspace();assert.throws(()=>f.service.availability(f.store.findUserById('s1'),{coachId:'coach1',start:date,end:'2045-03-09'},now),e=>e.status===422);assert.deepEqual(f.store.readWorkspace(),before);
}
{
 const single={id:'independent-match',coachId:'coach1',date,start:'09:07',end:'12:13',location:'Zoom',booked:false,note:'manual',unknown:{keep:true}};
 const finiteTemplate={...template(),effectiveUntil:'2035-02-01'};
 const manual={id:'explicit-date',coachId:'coach1',date,start:single.start,end:single.end,location:'Zoom',kind:'open',source:'manual',note:'manual'};
 const f=make(config(),{slots:[single],scheduling:{configs:{coach1:config()},templates:[finiteTemplate],dateOverrides:[manual]}});
 f.command('c1','publish-availability',{openSlots:[{id:single.id,date,start:single.start,end:single.end,location:single.location,note:single.note}],editingScope:{mode:'weekly',start:'2035-01-08',end:'2035-02-01'},planning:{templates:[finiteTemplate],dateOverrides:[manual]}});
 assert(offers(f).length>0,'An explicit independent date survives a recurring cutoff even if it matches the old pattern');assert(f.store.readWorkspace().data.slots[0].unknown.keep);
}
function singleWithCanonical(row){return {...row,availabilityLocation:row.location};}
console.log('Long-term rule matrix PASS: exact preparation window/atomic failure, rest/dated lunch, A→Zoom→B physical route, actual Freestyle/per-rink permission, independent one-off unknowns and bounded read-only queries (memory domain service, NO TCP).');
