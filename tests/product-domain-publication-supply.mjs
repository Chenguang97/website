import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { openProductStore } from '../server/product/store.mjs';
import { hashPassword } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { setup, config, open, users, date, now } from './product-domain-support/fixture.mjs';

const directory=await mkdtemp('/private/tmp/publication-supply-');
const passwordHash=await hashPassword('SyntheticPublication2026!');
let serial=0;
function fixture(extra={}) {
  const store=openProductStore({databasePath:`${directory}/${++serial}.sqlite`});
  for(const user of users)store.createUser({...user,passwordHash});
  const data=setup(extra).store.readWorkspace().data;
  store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));
  const service=createDomainService({store});
  const command=(actor,type,payload,at=now)=>service.execute(store.findUserById(actor),{id:`command-${++serial}`,expectedRevision:store.readWorkspace().revision,type,payload},at);
  return {store,service,command};
}
const supply=(id,start,end,location='A',day=date)=>({id,date:day,start,end,location});
const booking=(id,start,end,location='A',day=date)=>({...supply(id,start,end,location,day),coachId:'coach1',availabilityLocation:location,booked:true,status:'Booked',studentUserId:'s1',lessonId:'l30',lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{keep:[1]}},unknown:{retained:true}});
const block=(id,start,end,source='manual',extra={})=>({id,coachId:'coach1',date,start,end,source,kind:'rest',locked:true,...extra});
function rejectsPublication(f, payload, code) {
  const before=f.store.readWorkspace();
  assert.throws(()=>f.command('c1','publish-availability',payload),error=>error.code==='schedule'&&error.details.issues.some(issue=>issue.code===code),code);
  assert.deepEqual(f.store.readWorkspace(),before,'Failed publish is atomic, including actual appointment bytes/history');
}
try {
  for(const gap of [0,9])for(const fragmented of [false,true]) {
    const rules={...config(),sameRinkGap:gap,onlinePreparationMinutes:7};
    const f=fixture({scheduling:{configs:{coach1:rules}}});
    try {
      const rows=fragmented?[supply('first','09:00','09:15'),supply('second','09:15','09:30'),supply('separate','11:00','12:00')]:[supply('continuous','09:00','12:00')];
      const input=structuredClone(rows);
      f.command('c1','publish-availability',{openSlots:rows,config:rules});
      assert.deepEqual(rows,input);assert.equal(f.store.readWorkspace().data.slots.filter(row=>row.coachId==='coach1'&&!row.booked).length,rows.length,'No arbitrary merging or filling actual gaps');
      const offers=f.service.availability(f.store.findUserById('s1'),{date,coachId:'coach1',duration:30},now).slots;
      assert(offers.some(row=>row.start==='09:00'));
      const offer=offers.find(row=>row.start==='09:00');
      f.command('s1','book',{slotId:offer.sourceSlotId,lessonId:'l30',start:offer.start});
      assert.equal(f.store.readWorkspace().data.slots.find(row=>row.booked).lessonPrice,60);
    } finally {f.store.close();}
  }
  {
    const original=booking('actual','10:00','10:30');const rules={...config(),sameRinkGap:9};
    const f=fixture({slots:[original,open('source','09:00','12:00')],scheduling:{configs:{coach1:rules}}});
    try {
      f.command('c1','publish-availability',{openSlots:[supply('before','09:00','10:00'),supply('after','10:30','12:00')],config:rules});
      assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===original.id),original);
      const offers=f.service.availability(f.store.findUserById('s2'),{date,coachId:'coach1',duration:30},now).slots;
      assert(offers.some(row=>row.start==='09:00'));assert(!offers.some(row=>row.start==='09:30'||row.start==='10:30'),'Actual gap still filters candidates');
      const id=f.store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start==='09:00').id;
      assert.throws(()=>f.command('s2','book',{slotId:id,start:'09:30',lessonId:'l30'}),error=>error.code==='gap');
    } finally {f.store.close();}
  }
  // Actual D wire payload captured before correction, not a runtime Git oracle.
  {
    const today='2035-01-01';const actual=booking('confirmed','09:00','09:30','A',today);
    const f=fixture({slots:[open('a','08:00','12:00','A','coach1',today),open('b','14:00','17:30','B','coach1',today),actual]});
    try {
      const payload=JSON.parse(fs.readFileSync(new URL('./fixtures/publication-supply-wire.json',import.meta.url)));
      assert.equal(payload.config.sameRinkGap,9);assert.equal(payload.config.onlinePreparationMinutes,7);
      f.command('c1','publish-availability',payload);
      assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===actual.id),actual);
      assert(f.store.readWorkspace().data.scheduling.blocks.some(row=>row.kind==='commute'));
    } finally {f.store.close();}
  }
  // Supply cannot overwrite concrete reserved rest/preparation/travel/lunch.
  for(const [reserved,code] of [
    [block('rest','09:00','09:30'),'other-rest'],
    [block('prep','09:00','09:30','online-preparation',{relatedBookingIds:['online']}),'online-preparation'],
    [block('lunch','09:00','09:30','lunch'),'lunch'],
    [block('travel','09:00','09:30','manual',{kind:'commute',from:'A',to:'B'}),'route-insufficient'],
  ]) {
    const rules=config();rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];
    const f=fixture({scheduling:{configs:{coach1:rules},blocks:[reserved]}});
    try {rejectsPublication(f,{openSlots:[supply('collision','09:00','09:30')],config:rules},code);} finally {f.store.close();}
  }
  // Concrete adjacent appointments, not supply, still require class gap.
  {
    const rules={...config(),sameRinkGap:9};
    const f=fixture({slots:[booking('a','09:00','09:30'),booking('b','09:30','10:00'),open('later','11:00','12:00')],scheduling:{configs:{coach1:rules}}});
    try {rejectsPublication(f,{openSlots:[supply('later','11:00','12:00')]},'class-gap');} finally {f.store.close();}
  }
  // Prospective Zoom is supply, not an already established online lesson.
  {
    const rules={...config(),sameRinkGap:9,onlinePreparationMinutes:10};
    const f=fixture({scheduling:{configs:{coach1:rules}}});
    try {
      f.command('c1','publish-availability',{config:rules,openSlots:[supply('z1','10:00','10:15','Zoom'),supply('z2','10:15','11:00','Zoom')]});
      assert.throws(()=>f.command('s1','book',{slotId:'z1',lessonId:'l30'}),error=>error.code==='online-preparation');
      const offer=f.service.availability(f.store.findUserById('s1'),{date,coachId:'coach1',duration:30},now).slots.find(row=>row.start==='10:15');assert(offer);
      f.command('s1','book',{slotId:offer.id,lessonId:'l30',start:offer.start});
    } finally {f.store.close();}
  }
  for (const scenario of ['valid','missing','insufficient','prep','lunch']) {
    const rules={...config(),sameRinkGap:9,onlinePreparationMinutes:10};
    if(scenario!=='missing')rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];
    const original=[booking('a','09:00',scenario==='prep'?'10:00':'09:30'),booking('z',scenario==='prep'?'10:05':scenario==='insufficient'?'09:45':'10:00',scenario==='prep'?'10:35':scenario==='insufficient'?'10:15':'10:30','Zoom'),booking('b',scenario==='insufficient'?'10:35':'11:00','11:30','B')];
    const prep=block('reserved-prep',scenario==='prep'?'09:55':scenario==='insufficient'?'09:35':'09:50',original[1].start,'online-preparation',{relatedBookingIds:['z']});
    if(scenario==='lunch'){rules.lunch={mode:'fixed',start:'12:00',end:'12:30',duration:30};original.push(booking('noon','12:00','13:00','B'));}
    const f=fixture({slots:[...original,open('future','14:00','15:00','B')],scheduling:{configs:{coach1:rules},blocks:[prep]}});
    try {
      const payload={openSlots:[supply('future','14:00','15:00','B')],config:rules};
      if(scenario==='valid')f.command('c1','publish-availability',payload);
      else rejectsPublication(f,payload,{missing:'route-missing',insufficient:'route-insufficient',prep:'online-preparation',lunch:'lunch'}[scenario]);
      for(const row of original)assert.deepEqual(f.store.readWorkspace().data.slots.find(value=>value.id===row.id),row);
    } finally {f.store.close();}
  }
  // The provenance field is metadata only, detached and enum validated.
  {
    const f=fixture({slots:[{...open('same','09:00','10:00'),unknown:{retained:[1]},planningSource:'generated'}]});
    try {
      f.command('c1','publish-availability',{openSlots:[{...supply('same','09:00','10:00'),planningSource:'manual'}]});
      const saved=f.store.readWorkspace().data.slots.find(row=>row.id==='same');assert.equal(saved.planningSource,'manual');assert.deepEqual(saved.unknown,{retained:[1]});
      f.command('c1','publish-availability',{openSlots:[supply('same','09:00','10:00')]});
      assert.equal(f.store.readWorkspace().data.slots.find(row=>row.id==='same').planningSource,'manual','Omitted metadata preserves same-ID legacy facts');
      for(const value of [null,false,0,'bad',[],{}]) {
        const before=f.store.readWorkspace();
        assert.throws(()=>f.command('c1','publish-availability',{openSlots:[{...supply('same','09:00','10:00'),planningSource:value}]}),error=>error.status===422);
        assert.deepEqual(f.store.readWorkspace(),before);
      }
      f.command('c1','publish-availability',{openSlots:[{...supply('same','09:00','10:00'),planningSource:'generated'}]});
      assert.equal(f.store.readWorkspace().data.slots.find(row=>row.id==='same').planningSource,'generated');
    } finally {f.store.close();}
  }
  for(const separated of [false,true]) {
    const rules={...config(),sameRinkGap:9};
    const locks=[{...open('lock1','09:00','09:15'),kind:'open',locked:true},{...open('lock2',separated?'09:20':'09:15','09:30'),kind:'open',locked:true}];
    const f=fixture({scheduling:{configs:{coach1:rules},locks}});
    try {
      f.command('c1','publish-availability',{openSlots:[supply('raw','09:00','09:30')],config:rules});
      assert.deepEqual(f.store.readWorkspace().data.scheduling.locks,locks,'Locked supply stays separate, with genuine gaps unchanged');
    } finally {f.store.close();}
  }
  {
    const rules={...config(),sameRinkGap:9};
    const locks=[{...open('lock-a','09:00','09:15'),kind:'open',locked:true},{...open('lock-b','09:15','09:30','B'),kind:'open',locked:true}];
    const f=fixture({scheduling:{configs:{coach1:rules},locks}});
    try {rejectsPublication(f,{openSlots:[supply('later','11:00','12:00')]},'route-missing');} finally {f.store.close();}
  }
  // Parent's generated fixed-lunch/rest/prep scenario, then real reload and save.
  for(const gap of [0,9]) {
    const rules={...config(),sameRinkGap:gap,onlinePreparationMinutes:15,lunch:{mode:'fixed',start:'12:05',end:'12:35',duration:30},rests:[{days:[0,1,2,3,4,5,6],start:'15:00',end:'15:15'}]};
    const original=booking('first-day','09:00','09:30');
    const f=fixture({slots:[original,open('whole','08:00','18:00')],scheduling:{configs:{coach1:rules}}});
    try {
      const day=f.service.preview(f.store.findUserById('c1'),{dates:[date],config:rules},now).days[0];
      assert.notEqual(day.feasible,false);
      const rows=day.open.flatMap((row,index)=>{const result=[];let at=Number(row.start.slice(0,2))*60+Number(row.start.slice(3));const end=Number(row.end.slice(0,2))*60+Number(row.end.slice(3));const format=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');for(;at<end;at+=15)result.push(supply('piece-'+index+'-'+at,format(at),format(Math.min(at+15,end)),row.location));return result;});
      f.command('c1','publish-availability',{config:rules,openSlots:rows,planning:{blocks:day.blocks}});
      for(let repeat=0;repeat<2;repeat++) {
        const refreshed=f.service.bootstrap(f.store.findUserById('c1'),now).data;
        const savedOpen=refreshed.slots.filter(row=>!row.booked).map(row=>supply(row.id,row.start,row.end,row.location));
        f.command('c1','publish-availability',{config:rules,openSlots:savedOpen,planning:{blocks:refreshed.scheduling.blocks}});
        assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===original.id),original);
        const blocks=f.store.readWorkspace().data.scheduling.blocks;
        assert.equal(blocks.filter(row=>row.start==='12:05'&&row.end==='12:35').length,1);
        assert.equal(blocks.filter(row=>row.start==='15:00'&&row.end==='15:15').length,1);
      }
    } finally {f.store.close();}
  }
  for(const source of ['online-preparation','runtime','ordinary','wrong','short']) {
    const rules={...config(),onlinePreparationMinutes:10};
    const original=booking('online','10:00','10:30','Zoom');
    const reserved=block('reserved',source==='short'?'09:55':'09:50','10:00',source==='ordinary'?'manual':source==='runtime'?'manual':'online-preparation',{relatedBookingIds:[source==='wrong'?'unrelated':'online'],...(source==='runtime'?{originalSource:'online-preparation'}:{})});
    const f=fixture({slots:[original,open('later','11:00','12:00')],scheduling:{configs:{coach1:rules},blocks:[reserved]}});
    try {
      const payload={openSlots:[supply('later','11:00','12:00')]};
      if(['online-preparation','runtime'].includes(source))f.command('c1','publish-availability',payload);
      else rejectsPublication(f,payload,'online-preparation');
      assert.deepEqual(f.store.readWorkspace().data.slots.find(row=>row.id===original.id),original);
    } finally {f.store.close();}
  }
} finally {await rm(directory,{recursive:true,force:true});}
console.log('Publication supply PASS: actual SQLite contiguous/manual/fragment/default0/gap9/prep7/actual D wire; booking price and actual gap/prep enforce, reserved rest/prep/lunch/commute rejection and atomic unchanged appointment facts.');
