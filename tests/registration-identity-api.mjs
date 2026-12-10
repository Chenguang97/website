import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, now, profile } from './product-domain-support/fixture.mjs';
import { openProductStore } from '../server/product/store.mjs';
import { createAuthService } from '../server/product/auth.mjs';
import { createDomainService } from '../server/product/domain-service.mjs';
const p=setup({studentProfiles:{s1:{version:2,contact:{name:'  Legacy contact  ',unknown:{keep:true}},unknown:{private:true}}},coachProfiles:{coach1:{...profile('Legacy public display'),email:'legacy-private@example.test',unknown:{keep:true}},coach2:profile('Other')}});
const userBefore=JSON.stringify(p.store.listUsers());
const booking=p.command('s1','book',{slotId:'open1',lessonId:'l30',start:'10:00',location:'A'}).result.bookingId;
const bookings=JSON.stringify(p.store.readWorkspace().data.slots);
function reject(actor,type,payload){const saved=JSON.stringify(p.store.inspect());assert.throws(()=>p.command(actor,type,payload));assert.equal(JSON.stringify(p.store.inspect()),saved,'rejected identity mutation rolls back rows/revision/audit/receipts/auth');}
for(const patch of [{contact:{name:'Forgery'}},{contact:{email:'forged@test.local'}},{name:'Forgery'},{email:'forged@test.local'},{registeredName:'Forgery'},{loginEmail:'forged@test.local'},{user:{name:'Forgery'}}])reject('s1','save-student-profile',{profileVersion:2,patch});
p.command('s1','save-student-profile',{profileVersion:2,patch:{contact:{phone:'555-1234',preferredChannel:'sms'},guardian:{name:'Different Guardian',phone:'555'},emergencyContact:{name:'Different contact',relationship:'parent'}}});
p.command('s1','save-student-profile',{profileVersion:3,patch:{contact:{name:'  Legacy contact  ',phone:'555-5678'}}});
const student=p.store.readWorkspace().data.studentProfiles.s1;
assert.equal(student.contact.name,'  Legacy contact  ','legacy name roundtrip is exact, not trimmed or replaced by auth name');assert.deepEqual(student.contact.unknown,{keep:true});assert.deepEqual(student.unknown,{private:true});assert.equal(student.guardian.name,'Different Guardian');
const original=p.store.readWorkspace().data.coachProfiles.coach1;
for(const changed of [{...original,name:'Forgery'},{...original,email:'forged@test.local'},{...original,registeredName:'Forgery'},{...original,loginEmail:'forged@test.local'}])reject('c1','save-profile',{coachId:'coach1',profile:changed});
const {name,...editable}=original;p.command('c1','save-profile',{coachId:'coach1',profile:{...editable,bio:'Other fields still editable'}});
assert.equal(p.store.readWorkspace().data.coachProfiles.coach1.name,'Legacy public display');assert.equal(p.store.readWorkspace().data.coachProfiles.coach1.email,'legacy-private@example.test');
p.command('c1','save-profile',{coachId:'coach1',profile:{...original,bio:'Unchanged legacy name roundtrip'}});
assert.equal(JSON.stringify(p.store.listUsers()),userBefore);assert.equal(JSON.stringify(p.store.readWorkspace().data.slots),bookings,'account saves never move/cancel/reprice existing bookings');
// Public display name under the separate admin command is not auth registration.
p.command('a1','admin-save-coach-profile',{coachId:'coach1',profile:{...original,name:'Admin display correction'}});assert.equal(p.store.findUserById('c1').name,'Real Coach');
p.command('s1','modify-booking',{bookingId:booking,attendeeName:'Actually different pupil'});const attendee=p.store.readWorkspace().data.slots.find(row=>row.id===booking);assert.equal(attendee.student.name,'Actually different pupil');assert.equal(attendee.lessonPrice,60);assert.equal(p.store.findUserById('s1').name,'One');
// Actual register + sessions + SQLite + business API, no listener/TCP or fake auth.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'registration-identity-'));let db;
try {
 const databasePath=path.join(dir,'identity.sqlite');db=openProductStore({databasePath});
 const auth=createAuthService({store:db,clock:()=>now}),req={headers:{},socket:{remoteAddress:'127.0.0.1'}},res={setHeader(){}};
 const student=await auth.register(req,res,{name:'Registered Student',email:'Registered@student.test',password:'Identity-test-Password-2026!',role:'student'},null,false);
 const coach=await auth.register(req,res,{name:'Registered Coach',email:'Registered@coach.test',password:'Identity-test-Password-2026!',role:'coach'},null,false);
 let service=createDomainService({store:db});let i=0;const run=(user,type,payload)=>service.execute(user,{id:'identity-'+(++i),expectedRevision:db.readWorkspace().revision,type,payload},now);
 run(student.user,'save-student-profile',{profileVersion:0,patch:{contact:{phone:'555'},preferences:{durationMinutes:45}}});
 assert.throws(()=>run(student.user,'save-student-profile',{profileVersion:1,patch:{contact:{name:'Forged'}}}),{code:'account-identity-readonly'});
 const {name,privateMemo,...initialProfile}=profile();run(coach.user,'save-profile',{coachId:coach.user.coachId,profile:initialProfile});
 assert.equal(db.readWorkspace().data.coachProfiles[coach.user.coachId].name,'Registered Coach','first profile shell derives name only from authenticated registration');
 assert.throws(()=>run(coach.user,'save-profile',{coachId:coach.user.coachId,profile:{...initialProfile,name:'Forged'}}),{code:'account-identity-readonly'});
 const sid=student.user.id,cid=coach.user.id;db.close();db=openProductStore({databasePath});service=createDomainService({store:db});
 assert.equal(db.findUserById(sid).name,'Registered Student');assert.equal(db.findUserById(sid).email,'registered@student.test');assert.equal(db.findUserById(cid).name,'Registered Coach');assert.equal(db.findUserById(cid).email,'registered@coach.test');assert.equal(service.bootstrap(db.findUserById(sid),now).data.studentProfile.contact.phone,'555');
}finally{db?.close();fs.rmSync(dir,{recursive:true,force:true});}
console.log('Registration identity API PASS: actual auth register/session+SQLite/reopen and real business API; forged identity atomic rejection, normal phone/preferences, exact legacy/private/unknown preservation, coach first save, admin display/attendee distinct and booking price unchanged. NO TCP/browser.');
