import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { spawn } from 'node:child_process';import { fileURLToPath } from 'node:url';
import { openProductStore } from '../server/product/store.mjs';import { createDomainService } from '../server/product/domain-service.mjs';import { hashPassword } from '../server/product/auth.mjs';import { setup,users,now } from './product-domain-support/fixture.mjs';
if(process.argv[2]==='worker'){
 const request=JSON.parse(process.argv[3]);const store=openProductStore({databasePath:request.file});
 try{const service=createDomainService({store});const receipt=service.execute(store.findUserById(request.actor),request.command,now);process.stdout.write(JSON.stringify({ok:true,revision:receipt.revision,result:receipt.result}));}catch(e){process.stdout.write(JSON.stringify({ok:false,code:e.code,status:e.status}));}finally{store.close();}
}else{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'weekly-competition-'));const script=fileURLToPath(import.meta.url);const passwordHash=await hashPassword('SyntheticWeeklyRace2026!');
 const child=request=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,[script,'worker',JSON.stringify(request)],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';p.stdout.on('data',x=>stdout+=x);p.stderr.on('data',x=>stderr+=x);p.on('error',reject);p.on('close',code=>{if(code)reject(Error(stderr));else resolve(JSON.parse(stdout));});});
 try{
  for(const same of [false,true]){
   const file=path.join(dir,same?'same.sqlite':'race.sqlite');const store=openProductStore({databasePath:file});for(const u of users)store.createUser({...u,passwordHash});store.transaction(()=>store.writeWorkspace({expectedRevision:0,data:setup().store.readWorkspace().data}));
   const service=createDomainService({store});service.execute(store.findUserById('c1'),{id:'publish',expectedRevision:1,type:'publish-availability',payload:{openSlots:[],planning:{templates:[{id:'race-template',coachId:'coach1',effectiveFrom:'2035-01-08',effectiveUntil:null,workWeek:[{weekday:0,start:'09:07',end:'12:13',location:'Zoom'}]}]}}},now);
   const offer=service.availability(store.findUserById('s1'),{coachId:'coach1',date:'2045-01-09'},now).slots[0];assert(offer);const revision=store.readWorkspace().revision;store.close();
   const make=(actor,id)=>({file,actor,command:{id,expectedRevision:revision,type:'book',payload:{slotId:offer.sourceSlotId,start:offer.start,lessonId:'l30'}}});
   const results=await Promise.all([child(make('s1','compete')),child(make(same?'s1':'s2',same?'compete':'other'))]);
   const reopened=openProductStore({databasePath:file});try{const current=reopened.readWorkspace();assert.equal(current.data.slots.filter(row=>row.booked&&row.date==='2045-01-09').length,1);assert.equal(current.revision,revision+1);if(same){assert(results.every(x=>x.ok));assert.equal(results[0].result.bookingId,results[1].result.bookingId);}else{assert.equal(results.filter(x=>x.ok).length,1);assert.equal(results.find(x=>!x.ok).code,'revision-conflict');}}finally{reopened.close();}
  }
  console.log('Long-term competition PASS actual SQLite/two OS processes NO TCP: one winner at same revision; identical idempotency key returns one booking/one revision; on-demand day facts stay atomic.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
