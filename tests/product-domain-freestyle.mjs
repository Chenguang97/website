import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { hashPassword } from '../server/product/auth.mjs';
import { openProductStore } from '../server/product/store.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
import { createProductApi } from '../server/product/product-api.mjs';
import { freestyleEligibility, intersectFreestyleAvailability } from '../js/domain/freestyle-sessions.mjs';
import { setup, users, date, now, open } from './product-domain-support/fixture.mjs';

const session = (id, start = '09:00', end = '10:00', extra = {}) => ({ id, rinkId: 'rink-a', date, start, end, active: true, name: 'Practice', price: 12.5, capacity: 0, ...extra });
const candidate = { date, start: '09:00', end: '09:30', location: 'A' };
const rinks = [{ id: 'rink-a', name: 'A' }, { id: 'rink-b', name: 'B' }];
const adjacent = [session('left','09:00','09:15'),session('right','09:15','09:30')];
for (const [rows, allowed] of [
  [[],false], [[session('outside','11:00','12:00')],false], [adjacent,false],
  [[session('good')],true], [[session('disabled','09:00','10:00',{active:false})],false],
  [[session('other','09:00','10:00',{rinkId:'rink-b'})],false],
  [[session('day','09:00','10:00',{date:'2035-01-09'})],false],
  [[session('bad','09:00','24:01')],false],
]) {
  const before=structuredClone(rows);
  assert.equal(freestyleEligibility(candidate, rows, rinks).allowed, allowed);
  assert.deepEqual(rows,before);
}
assert.equal(freestyleEligibility(candidate,[session('closed')],[{id:'rink-a',name:'A',active:false}]).allowed,false);
assert.equal(freestyleEligibility({...candidate,location:'Zoom'}, [], []).allowed,true);
assert.equal(freestyleEligibility({...candidate,start:'23:30',end:'24:00'},[session('late','23:00','24:00')],rinks).allowed,true);
assert.equal(freestyleEligibility({...candidate,start:'09:01',end:'09:31'},[session('edge','09:00','09:30')],rinks).allowed,false);
assert.equal(freestyleEligibility(candidate,[session('a'),session('b','08:59','09:31')],rinks).matches.length,2);
assert.deepEqual(intersectFreestyleAvailability({...candidate,end:'10:00'}, adjacent,rinks).map(row=>[row.start,row.end,row.sessionId]),[['09:00','09:15','left'],['09:15','09:30','right']]);

const directory=await mkdtemp('/private/tmp/product-freestyle-');
const passwordHash=await hashPassword('SyntheticFreestyle2026!');
let serial=0;
function fixture(rows, extra={}) {
  const store=openProductStore({databasePath:`${directory}/${++serial}.sqlite`});
  for (const user of users) store.createUser({...user,passwordHash});
  const data=setup({freestyleSessions:rows,...extra}).store.readWorkspace().data;
  store.transaction(()=>store.writeWorkspace({expectedRevision:0,data}));
  const service=createDomainService({store,timeZone:'America/Phoenix'});
  const command=(actor,type,payload)=>service.execute(store.findUserById(actor),{id:`command-${++serial}`,expectedRevision:store.readWorkspace().revision,type,payload},now);
  return {store,service,command};
}
const rejected=(fn)=>assert.throws(fn,error=>error.code==='freestyle-session'&&error.status===409);
try {
  for (const rows of [[],adjacent,[session('outside','11:00','12:00')],[session('inactive','09:00','10:00',{active:false})],[session('other','09:00','10:00',{rinkId:'rink-b'})]]) {
    const {store,service,command}=fixture(rows);
    try {
      const before=store.readWorkspace();
      assert(!service.availability(store.findUserById('s1'),{date,coachId:'coach1'},now).slots.some(row=>row.start==='09:00'));
      rejected(()=>command('s1','book',{slotId:'open1',lessonId:'l30'}));
      assert.deepEqual(store.readWorkspace(),before);
      // Direct API command dispatch with actual SQLite, no TCP/auth mock claims.
      let status,body;
      const id=`api-${++serial}`;
      await createProductApi()({req:{method:'POST',headers:{'idempotency-key':id},productBody:{id,expectedRevision:before.revision,type:'book',payload:{slotId:'open1',lessonId:'l30'}}},res:{writeHead(value){status=value;},end(value){body=JSON.parse(value);}},url:new URL('https://test.local/api/commands'),user:store.findUserById('s1'),store,now});
      assert.equal(status,409);assert.equal(body.code,'freestyle-session');
      assert.deepEqual(store.readWorkspace(),before);
    } finally {store.close();}
  }
  {
    const rows=[session('one','09:07','09:37'),session('two','09:00','10:00')];
    const {store,service,command}=fixture(rows);
    try {
      const offer=service.availability(store.findUserById('s1'),{date,coachId:'coach1',duration:30},now).slots.find(row=>row.start==='09:07');
      assert(offer,'Session minute boundary is an actual intersection start');
      assert.deepEqual(offer.matchingSessions.map(row=>row.sessionId),['one','two']);
      assert.deepEqual(Object.keys(offer.matchingSessions[0]),['sessionId','name','start','end','rinkId','ticketPrice']);
      assert.equal(offer.iceTicketIncluded,false);assert.equal(offer.iceTicketRequired,true);assert.equal(offer.price,60);
      const result=command('s1','book',{slotId:offer.id,lessonId:'l30',start:offer.start});
      const booking=store.readWorkspace().data.slots.find(row=>row.id===result.result.bookingId);
      assert.equal(booking.lessonPrice,60,'Ticket price never added to lesson price; capacity0 not a lesson capacity rule');
      const saved=structuredClone(booking);
      const effect=command('a1','admin-import-sessions',{sessions:rows.map(row=>({...row,active:false}))});
      assert.equal(effect.result.existingBookingsPreserved,true);assert.deepEqual(effect.result.affectedBookingIds,[booking.id]);
      assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking.id),saved);
      const projected=service.bootstrap(store.findUserById('s1'),now).data.slots.find(row=>row.id===booking.id);
      assert.deepEqual(projected.matchingSessions,[]);assert.equal(projected.lessonPrice,60);
      command('c1','publish-availability',{openSlots:[{date,start:'10:00',end:'16:00',location:'A'}]});
      assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking.id),saved,'Publishing never invalidates accepted facts');
      assert.equal(service.availability(store.findUserById('s2'),{date,coachId:'coach1'},now).slots.length,0);
    } finally {store.close();}
  }
  {
    const {store,command}=fixture([session('first')], {scheduling:{configs:{}}});
    try {
      const booking=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.bookingId;
      const original=store.readWorkspace().data.slots.find(row=>row.id===booking);
      rejected(()=>command('s1','modify-booking',{bookingId:booking,slotId:store.readWorkspace().data.slots.find(row=>!row.booked&&row.coachId==='coach1'&&row.start<='11:00'&&row.end>'11:00').id,start:'11:00'}));
      assert.deepEqual(store.readWorkspace().data.slots.find(row=>row.id===booking),original);
      const requestId=command('s1','create-request',{coachId:'coach1',bookingId:booking,proposal:{date,start:'11:00',end:'11:30',location:'A',lessonId:'l30',price:73.25}}).result.requestId;
      const before=store.readWorkspace();
      rejected(()=>command('c1','accept-request',{requestId,proposalVersion:1}));
      assert.deepEqual(store.readWorkspace(),before,'Final acceptance rollback retains original booking, price and request');
      const cancelled=command('s1','cancel-booking',{bookingId:booking});
      command('a1','admin-import-sessions',{sessions:[session('first','09:00','10:00',{active:false})]});
      const after=store.readWorkspace();
      rejected(()=>command('s1','undo-booking',{token:cancelled.result.undoToken}));
      assert.deepEqual(store.readWorkspace(),after,'Unsafe restoration retains undo token and cancelled state');
    } finally {store.close();}
  }
  {
    const legacy={...candidate,id:'legacy-confirmed',availabilityLocation:'A',coachId:'coach1',booked:true,status:'Booked',studentUserId:'s1',lessonPrice:127.25,student:{name:'Original',email:'original@test.local',unknown:{retain:1}},unknown:{keep:[1]}};
    const {store,service,command}=fixture([session('deleted')],{slots:[legacy,open('later','11:00','12:00')]});
    try {
      // Simulate an absent/deleted upstream admission fact, not a new delete API.
      const current=store.readWorkspace();current.data.freestyleSessions=[];
      store.transaction(()=>store.writeWorkspace({expectedRevision:current.revision,data:current.data}));
      const before=store.readWorkspace();
      assert(service.bootstrap(store.findUserById('s1'),now).data.slots.some(row=>row.id===legacy.id));
      rejected(()=>command('s2','book',{slotId:'later',lessonId:'l30'}));
      assert.deepEqual(store.readWorkspace(),before);
      assert.deepEqual(before.data.slots.find(row=>row.id===legacy.id),legacy);
    } finally {store.close();}
  }
  for (const location of ['Zoom','A']) {
    const rows=location==='Zoom'?[]:[session('late','23:00','24:00')];
    const supply=location==='Zoom'?open('online','09:00','10:00','Zoom'):open('late','23:30','24:00');
    const {store,command,service}=fixture(rows,{slots:[supply],scheduling:{configs:{}}});
    try {
      const offer=service.availability(store.findUserById('s1'),{date,coachId:'coach1',duration:30},now).slots.find(row=>row.start===supply.start);
      assert(offer);assert.equal(offer.iceTicketRequired,location!=='Zoom');
      command('s1','book',{slotId:supply.id,lessonId:'l30'});
    } finally {store.close();}
  }
  {
    const {store,service}=fixture([],{slots:[open('public','10:00','10:30','A','coach1','2035-01-01')]});
    try {assert.deepEqual(service.bootstrap(null,now).data.availability,[]);} finally {store.close();}
  }
} finally {await rm(directory,{recursive:true,force:true});}
console.log('Freestyle PASS: pure containment/no union/overlaps/minutes/24:00/Zoom/input immutability; actual SQLite query, API dispatch, direct book/move/agreement/undo, disabled-session booking protection, ticket DTO, publish isolation and anonymous filtering. No TCP/browser claim.');
