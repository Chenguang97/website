import assert from 'node:assert/strict';
import { setup, date, now, profile } from './product-domain-support/fixture.mjs';
const error=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
{
 const {command,store,service}=setup();
 const booking=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
 const before=store.readWorkspace().data.slots.find(row=>row.id===booking);
 command('a1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'suspended'});
 assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking),before);
 const student=service.bootstrap(store.findUserById('s2'),now);
 assert(!student.data.slots.some(row=>!row.booked&&row.coachId==='coach1'&&row.location==='A'));
 assert.deepEqual(student.data.coachProfiles.coach1.servedRinks,['B']);
 const future=store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1');
 error(()=>command('s2','book',{slotId:future.id,lessonId:'l30'}),'rink-permission');
 error(()=>command('c1','publish-availability',{openSlots:[{date,start:'13:00',end:'15:00',location:'A'}]}),'rink-permission');
 error(()=>command('c1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'approved'}),'forbidden');
 command('a1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'removed'});
 assert(store.readWorkspace().data.rinkPermissions.some(row=>row.coachId==='coach1'&&row.rinkId==='rink-b'&&row.status==='approved'));
 command('a1','admin-set-rink-permission',{coachId:'coach1',rinkId:'rink-a',status:'approved'});
 const edited=profile();edited.lessonOptions[0].price=73.25;edited.photoUrl='/assets/demo-photos/maya.svg';edited.travelsToOtherRinks=true;
 command('a1','admin-save-coach-profile',{coachId:'coach1',profile:edited});
 assert.equal(store.readWorkspace().data.coachProfiles.coach1.travelsToOtherRinks,true);
 assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booking).lessonPrice,60);
 assert.equal(store.inspect().audit.at(-1).action,'admin-save-coach-profile');
 error(()=>command('s1','admin-save-coach-profile',{coachId:'coach1',profile:edited}),'forbidden');
}
{
 const {command,store}=setup({rinkPermissions:[]});
 error(()=>command('s1','book',{slotId:'open1',lessonId:'l30'}),'rink-permission');
 command('a1','admin-update-rink',{rink:{id:'new-rink',name:'New',active:true}});
 assert.deepEqual(store.readWorkspace().data.rinkPermissions,[],'New rink does not auto-approve');
}
{
 const {command,store}=setup();
 command('c1','save-profile',{profile:{travelsToOtherRinks:true,photoUrl:'/assets/demo-photos/maya.svg'}});
 for(const photoUrl of ['//evil.test/a','javascript:alert(1)','/assets/../private','/assets/%2e%2e/private'])error(()=>command('c1','save-profile',{profile:{photoUrl}}),'profile');
 error(()=>command('c1','save-profile',{profile:{travelsToOtherRinks:'true'}}),'profile');
 error(()=>command('c1','save-profile',{profile:{lessonOptions:[null]}}),'invalid');
 error(()=>command('c1','save-profile',{profile:{privateMemo:'replace private field'}}),'invalid-field');
 command('c1','save-profile',{profile:{travelsToOtherRinks:false,photoUrl:'assets/coach/photo.png'}});
 assert.equal(store.readWorkspace().data.coachProfiles.coach1.travelsToOtherRinks,false);
}
{
 const block={id:'keep-meta',coachId:'coach1',date,start:'17:00',end:'18:00',location:'Unavailable',reason:'Keep reason',unknown:{keep:[1]}};
 const {command,store}=setup({blockedExceptions:[block]});
 command('c1','publish-availability',{openSlots:[{date,start:'09:00',end:'16:00',location:'A'}],blockedExceptions:[{id:block.id,date,start:'16:30',end:'18:00'}]});
 const next=store.readWorkspace().data.blockedExceptions.find(row=>row.id===block.id);
 assert.equal(next.reason,block.reason);assert.deepEqual(next.unknown,block.unknown);assert.equal(next.start,'16:30');
}
console.log('Product rink permissions/profile compatibility PASS: explicit per-rink grants, independent suspend/remove, prior bookings protected, admin priced profile audit, real editable boolean/local assets/unknown block metadata.');
