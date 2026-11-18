import assert from 'node:assert/strict';
import { setup, open, config, now } from './product-domain-support/fixture.mjs';
const date='2035-01-01';
const dataWith=extra=>({slots:[open('window','10:00','10:30','A','coach1',date)],...extra});
for(const kind of ['blocked','closure','prep','commute']) {
 let data=dataWith({});
 if(kind==='blocked')data.blockedExceptions=[{id:'private-block',coachId:'coach1',date,start:'10:00',end:'10:30',reason:'SECRET reason'}];
 if(kind==='closure')data.rinks=[{id:'rink-a',name:'A',active:true,closures:[{date,start:'10:00',end:'10:30'}]}];
 if(kind==='prep'||kind==='commute') {
  const rules=config();rules.onlinePreparationMinutes=10;
  data={slots:[open('window','10:00','10:30','Zoom','coach1',date),{id:'private-anchor',coachId:'coach1',date,start:'09:30',end:kind==='prep'?'10:00':'09:30',location:'A',booked:true,status:'Booked',studentUserId:'s2',student:{email:'PRIVATE@test.local'}}],scheduling:{configs:{coach1:rules}}};
  if(kind==='commute') {
   data.slots[1].start='09:00';
   data.slots.push({id:'private-b',coachId:'coach1',date,start:'10:40',end:'11:00',location:'B',booked:true,status:'Booked',studentUserId:'s2'});
   rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];
  }
 }
 const {service,store}=setup(data);
 const anon=service.bootstrap(null,now);
 assert.deepEqual(anon.data.availability,[],kind);
 const student=service.bootstrap(store.findUserById('s1'),now);
 assert.deepEqual(student.data.availability,[],kind);
 assert(!student.data.slots.some(row=>!row.booked),kind);
 assert(!JSON.stringify(anon).includes('PRIVATE'));assert(!JSON.stringify(anon).includes('private-'));assert(!JSON.stringify(anon).includes('coach1'));
}
{
 const {service,store,command}=setup(dataWith({}));
 const anon=service.bootstrap(null,now);assert(anon.data.availability.length);assert(anon.data.availability.every(row=>Object.keys(row).sort().join(',')==='date,end,hasOpenSlot,start'));
 const student=service.bootstrap(store.findUserById('s1'),now);assert(student.data.availability.length);
 const offered=student.data.slots.find(row=>!row.booked);assert(offered.sourceSlotId==='window');assert(offered.offeredLessonIds.includes('l30'));
 const result=command('s1','book',{slotId:offered.sourceSlotId,lessonId:'l30',start:offered.start,location:offered.location});assert(result.ok);
}
console.log('Product bootstrap correctness PASS: anonymous and student use actual offer kernel; blocked/closure/prep/commute counterexamples filtered, strict anonymous DTO, executable typed source reference.');

{
 const historical={id:'other-history',coachId:'coach1',date:'2034-12-31',start:'09:00',end:'10:00',location:'A',booked:true,status:'Booked',studentUserId:'s2',student:{email:'HISTORICAL@test.local'}};
 const owned={...historical,id:'own-history',studentUserId:'s1'};
 const {store,service}=setup({slots:[historical,owned]});
 const projection=service.bootstrap(store.findUserById('s1'),now).data;
 assert(projection.slots.some(row=>row.id==='own-history'));
 assert(!projection.slots.some(row=>row.status==='Busy'&&row.date<'2035-01-01'),'Foreign history is not exposed even as occupied rows');
}
