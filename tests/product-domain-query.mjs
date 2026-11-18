import assert from 'node:assert/strict';
import { setup, now, date, open, config } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
{
 const {store,service,command}=setup();
 const before=signature(store.inspect());
 const queried=service.availability(store.findUserById('s1'),{coachId:'coach1',date,duration:'30'},now);
 assert(queried.slots.some(row=>row.start==='09:00'));
 assert.equal(signature(store.inspect()),before);
 const picked=queried.slots.find(row=>row.start==='10:15');
 assert(picked);command('s1','book',{slotId:picked.id,lessonId:picked.lessonId,start:picked.start,location:picked.location});
 const next=service.availability(store.findUserById('s1'),{coachId:'coach2',date,duration:'30'},now);
 assert(!next.slots.some(row=>row.start>='10:00'&&row.start<'10:45'));
 command('a1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'suspended'});
 assert.equal(service.availability(store.findUserById('s2'),{coachId:'coach1',date},now).slots.length,0);
 assert.throws(()=>service.availability(store.findUserById('s1'),{start:'0001-01-01',end:'9999-12-31'},now),e=>e.code==='invalid-range');
}
{
 const rules=config();rules.onlinePreparationMinutes=10;
 const {service,store}=setup({slots:[open('minute','09:40','10:10','Zoom'),{id:'prior',coachId:'coach1',date,start:'09:00',end:'09:35',location:'A',booked:true,status:'Booked'}],scheduling:{configs:{coach1:rules}}});
 assert(!service.availability(store.findUserById('s1'),{date,coachId:'coach1',duration:'30'},now).slots.some(row=>row.start==='09:40'));
}
console.log('Product authoritative query PASS: no write, selected starts executable, cross-coach student conflict, actual permission/prep guards and bounded untrusted date ranges.');
