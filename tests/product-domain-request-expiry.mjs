import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openProductStore } from "../server/product/store.mjs";
import { hashPassword } from "../server/product/auth.mjs";
import { createDomainService } from "../server/product/domain-service.mjs";

if (!process.argv.includes("--child")) {
  for (const zone of ["America/Phoenix","America/New_York","Asia/Tokyo"]) {
    const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),"--child"],{env:{...process.env,TZ:zone},encoding:"utf8"});
    assert.equal(result.status,0,zone+"\n"+result.stdout+result.stderr);process.stdout.write(result.stdout);
  }
} else {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"request-expiry-"));
  const passwordHash=await hashPassword("ExpiryFixturePassword2026!");
  try {
    for (const [index,sample] of [
      {zone:"America/New_York",now:"2026-03-07T17:00:00Z",date:"2026-03-08",start:"09:07",end:"09:37",expected:["2026-03-08T13:07:00.000Z","2026-03-08T13:07:00.000Z","2026-03-08T13:07:00.000Z"]},
      {zone:"America/New_York",now:"2026-10-30T12:00:00Z",date:"2026-11-04",start:"09:07",end:"09:37",expected:["2026-11-02T12:00:00.000Z","2026-11-02T13:00:00.000Z","2026-11-02T14:00:00.000Z"]},
      {zone:"Asia/Tokyo",now:"2026-11-18T00:00:00Z",date:"2026-11-19",start:"00:07",end:"00:37",expected:["2026-11-18T15:07:00.000Z","2026-11-18T15:07:00.000Z","2026-11-18T15:07:00.000Z"]},
    ].entries()) {
      const store=openProductStore({databasePath:path.join(temp,`${index}.sqlite`)});
      try {
        const student=store.createUser({name:"Student",email:`student${index}@test.local`,role:"student",passwordHash});
        const coach=store.createUser({name:"Coach",email:`coach${index}@test.local`,role:"coach",coachId:"coach",passwordHash});
        const initial=store.readWorkspace();initial.data.coachProfiles.coach={rate:60,basePriceUnitMinutes:30,servedRinks:["Rink"],lessonOptions:[{id:"L",name:"Lesson",duration:30,price:60}]};
        initial.data.slots=[{id:"historical",coachId:"coach",date:"2025-01-01",start:"09:07",end:"09:37",location:"Rink",booked:true,lessonPrice:73,unknown:{keep:true}}];
        store.transaction(()=>store.writeWorkspace({expectedRevision:initial.revision,data:initial.data}));
        const beforeSlots=store.readWorkspace().data.slots;
        const service=createDomainService({store,timeZone:sample.zone});let serial=0;
        const execute=(actor,type,payload,offset=0)=>service.execute(actor,{id:`operation-${++serial}`,expectedRevision:store.readWorkspace().revision,type,payload},new Date(Date.parse(sample.now)+offset*3600000));
        const requestId=execute(student,"create-request",{coachId:"coach",proposal:{date:sample.date,start:sample.start,end:sample.end,location:"Zoom",lessonId:"L",price:55}}).result.requestId;
        let request=store.readWorkspace().data.bookingRequests[0];assert.equal(request.expiresAt,sample.expected[0]);
        execute(coach,"propose-request",{requestId,proposal:{price:77.25}},1);
        request=store.readWorkspace().data.bookingRequests[0];assert.equal(request.expiresAt,sample.expected[1]);assert.equal(request.proposal.version,2);assert.equal(request.proposal.price,77.25);assert.equal(request.waitingFor,"student");assert.deepEqual(request.acceptedBy,["coach"]);
        execute(student,"extend-request",{requestId},2);
        request=store.readWorkspace().data.bookingRequests[0];assert.equal(request.expiresAt,sample.expected[2]);assert.equal(request.waitingFor,"student");assert.equal(request.proposal.version,2);assert.equal(request.proposal.price,77.25);assert(!JSON.stringify(request.events).includes('"demo"'));
        assert.deepEqual(store.readWorkspace().data.slots,beforeSlots,"Expiry reuse never changes established bookings/prices");
        if (index===0) {
          const before=store.readWorkspace(),audit=store.listAudit();
          assert.throws(()=>execute(coach,"propose-request",{requestId,proposal:{date:"2026-03-08",start:"02:30",end:"03:00"}},1),error=>error.code==="ambiguous-time"&&error.status===422);
          assert.deepEqual(store.readWorkspace(),before);assert.deepEqual(store.listAudit(),audit,"DST rejection rolls back actual SQLite command/audit");
        }
        assert.equal(store.validate().integrity,"ok");
      } finally {store.close();}
    }
    console.log(`Request expiry PASS: process ${process.env.TZ}, actual SQLite service create/propose/extend, explicit product zones, DST elapsed72h/lesson cap/rejection, price/version/waiting and booking preservation (NO HTTP).`);
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
}
