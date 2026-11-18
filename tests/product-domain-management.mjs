import assert from 'node:assert/strict';
import { setup, users, memoryStore, now, date, profile, config, open } from './product-domain-support/fixture.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { productTime, signature } from '../server/product/business-values.mjs';
const error=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
{
 const {store,command}=setup({freestyleSessions:[]});
 error(()=>command('s1','admin-update-user',{userId:'s2',changes:{role:'admin'}}),'forbidden');
 command('a1','admin-update-user',{userId:'s2',changes:{status:'suspended'}});
 error(()=>command('s2','book',{slotId:'open1',lessonId:'l30'}),'unauthenticated');
 error(()=>command('a1','admin-update-user',{userId:'a1',changes:{status:'suspended'}}),'self-permission');
 command('a1','admin-update-rink',{rink:{id:'rink-a',name:'A',active:true,address:'Location'}});
 command('a1','admin-import-sessions',{sessions:[{id:'session-a',rinkId:'rink-a',date,start:'09:00',end:'10:00',capacity:20}]});
 assert.equal(store.readWorkspace().data.freestyleSessions.length,1);
 const booking=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
 command('a1','admin-update-rink',{rink:{id:'rink-a',name:'A',closures:[{date,start:'09:00',end:'12:00'}]}});
 assert.equal(store.readWorkspace().data.slots.find(row=>row.id===booking).status,'Booked');
 error(()=>command('s1','book',{slotId:'open2',lessonId:'l30'}),'student-conflict');
 const future=store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start==='09:30');
 error(()=>command('s1','book',{slotId:future.id,lessonId:'l30'}),'rink-closed');
}
{
 const {store,service,command}=setup();
 const subscribed=command('s1','waitlist-subscribe',{coachId:'coach1',date,start:'11:00',end:'12:00',location:'A'});
 assert.equal(subscribed.result.externalNotification,false);
 assert.equal(service.bootstrap(store.findUserById('s1'),now).data.waitlist.length,1);
 assert.equal(service.bootstrap(store.findUserById('s2'),now).data.waitlist.length,0);
 error(()=>command('s2','waitlist-unsubscribe',{id:subscribed.result.id}),'not-found');
 command('s1','waitlist-unsubscribe',{id:subscribed.result.id});assert.equal(store.readWorkspace().data.waitlist.length,0);
}
{
 const {store,service,command}=setup();
 const foreign={id:'legacy-booking',coachId:'old',date,start:'07:00',end:'07:30',location:'A',booked:true,status:'Booked',student:{name:'Claim not by email',email:'one@test.local'},lessonPrice:33,unknown:{retain:1},studentUserId:'s1'};
 const payload={source:{slots:[foreign]},coachMapping:{old:'coach1'}};
 const dry=command('a1','legacy-import',payload);
 assert.equal(dry.result.dryRun,true);assert.equal(dry.result.unclaimed,1);assert.equal(store.readWorkspace().data.slots.some(row=>row.id===foreign.id),false);
 command('a1','legacy-import',{...payload,dryRun:false});
 const imported=store.readWorkspace().data.slots.find(row=>row.id===foreign.id);
 assert.equal(imported.studentUserId,null);assert.equal(imported.ownershipStatus,'unclaimed');assert.equal(imported.lessonPrice,33);assert.deepEqual(imported.unknown,{retain:1});
 assert(!service.bootstrap(store.findUserById('s1'),now).data.slots.some(row=>row.id===foreign.id),'Unverified email cannot claim legacy booking');
 assert.equal(command('a1','legacy-import',payload).result.valid,false);
 error(()=>command('a1','legacy-import',{...payload,dryRun:false}),'import-invalid');
 error(()=>command('s1','legacy-import',payload),'forbidden');
 command('a1','legacy-import',{dryRun:false,source:{slots:[{...foreign,id:'mapped',start:'07:30',end:'08:00'}]},coachMapping:{old:'coach1'},studentMapping:{mapped:'s1'}});
 assert(service.bootstrap(store.findUserById('s1'),now).data.slots.some(row=>row.id==='mapped'));
}
{
 const pending={id:'pending',email:'pending@test.local',name:'Actual Applicant',role:'coach',status:'pending',coachId:'new-coach'};
 const store=memoryStore({},[...users,pending]);const service=createDomainService({store});
 const initial=signature(store.inspect());
 const shell=service.bootstrap(pending,now).data.coachProfiles['new-coach'];
 assert.equal(shell.name,'Actual Applicant');assert.equal(shell.photoUrl,'');assert.deepEqual(shell.lessonOptions,[]);assert.deepEqual(shell.servedRinks,[]);assert(!JSON.stringify(shell).includes('Maya'));
 assert.equal(signature(store.inspect()),initial,'GET shell never saves');
 const exec=(actor,type,payload)=>service.execute(actor,{id:`cmd-${Math.random()}`,expectedRevision:store.readWorkspace().revision,type,payload},now);
 error(()=>exec(pending,'publish-availability',{openSlots:[]}),'coach-pending');
 exec(users[4],'admin-update-user',{userId:pending.id,changes:{status:'active'}});
 assert.deepEqual(service.bootstrap(pending,now).data.coachProfiles['new-coach'].lessonOptions,[]);
 assert(!Object.hasOwn(service.bootstrap(users[0],now).data.coachProfiles,'new-coach'));
 const complete={...shell,...profile('Actual Applicant'),id:'new-coach',coachId:'new-coach'};delete complete.privateMemo;
 error(()=>exec(pending,'save-profile',{profile:{...complete,coachId:'coach1'}}),'profile-identity');
 exec(pending,'save-profile',{profile:complete});
 assert(service.publicCoach('new-coach').profile.lessonOptions.length);
 assert.equal(store.readWorkspace().data.slots.length,0,'Completing profile does not invent supply/bookings');
}
{
 const time=productTime('America/Phoenix');
 assert.equal(time.instant('2036-02-29','24:00').toISOString(),'2036-03-01T07:00:00.000Z');
 assert.equal(time.wall(new Date('2035-01-01T06:59:59Z')).date,'2034-12-31');
 error(()=>time.instant('2035-02-29','09:00'),'invalid-range');
 const dst=productTime('America/New_York');
 error(()=>dst.instant('2035-03-11','02:30'),'ambiguous-time');
 error(()=>dst.instant('2035-11-04','01:30'),'ambiguous-time');
 assert.equal(dst.instant('2035-03-11','03:30').toISOString(),'2035-03-11T07:30:00.000Z');
}
console.log('Product domain management PASS: admin role/status/rinks/sessions, durable waitlist intent, dryrun/mapped/unclaimed legacy import, genuine new coach shell/no GET write/no demo, explicit timezone/leap/DST/24:00.');
