import { createDomainService } from '../../server/product/domain-service.mjs';
import { createSchedulingConfig } from '../../js/domain/scheduling-config.mjs';
import { copy, workspace } from '../../server/product/business-values.mjs';

// Test-only adapter implements A's synchronous contract. It is not a production
// database and proves no cross-process or SQLite durability claim.
export function memoryStore(data={},users=[]) {
  let state={revision:0,data:workspace(data),users:copy(users),receipts:[],audit:[]},inside=false;
  return {
    transaction(fn) {if(inside)throw Error('nested');const previous=copy(state);inside=true;try {const result=fn();if(result?.then)throw Error('async');return result;}catch(error){state=previous;throw error;}finally{inside=false;}},
    readWorkspace:()=>({revision:state.revision,data:copy(state.data)}),
    writeWorkspace({expectedRevision,data}) {if(!inside)throw Error('transaction required');if(expectedRevision!==state.revision)throw Error('stale');state.data=copy(data);state.revision++;return {revision:state.revision,data:copy(data)};},
    getReceipt:(actorId,key)=>copy(state.receipts.find(row=>row.actorId===actorId&&row.key===key)||null),
    putReceipt(row) {if(!inside)throw Error('transaction required');state.receipts.push(copy(row));},
    appendAudit(row){if(!inside)throw Error('transaction required');state.audit.push(copy(row));},
    findUserById:id=>copy(state.users.find(user=>user.id===id)||null),
    listUsers:()=>copy(state.users),
    updateUser(id,patch){if(!inside)throw Error('transaction required');state.users=state.users.map(user=>user.id===id?{...user,...patch}:user);return this.findUserById(id);},
    inspect:()=>copy(state),
  };
}
export const users=[{id:'s1',email:'one@test.local',name:'One',role:'student',status:'active',passwordHash:'SECRET-HASH'},{id:'s2',email:'two@test.local',name:'Two',role:'student',status:'active'},{id:'c1',email:'coach@test.local',name:'Real Coach',role:'coach',status:'active',coachId:'coach1'},{id:'c2',email:'other@test.local',name:'Other Coach',role:'coach',status:'active',coachId:'coach2'},{id:'a1',email:'admin@test.local',name:'Admin',role:'admin',status:'active'}];
export const now=new Date('2035-01-01T15:00:00Z'); // Phoenix08:00
export const date='2035-01-08';
export function profile(name='Real Coach') {return {name,rate:60,basePriceUnitMinutes:30,servedRinks:['A','B'],lessonOptions:[{id:'l30',name:'Lesson30',duration:30,price:60},{id:'l45',name:'Lesson45',duration:45,price:90}],privateMemo:'PRIVATE-MEMO'};}
export function config() {
  const config=createSchedulingConfig(['A','B']);config.enabled=true;config.workHoursSource='availability';config.sameRinkGap=0;config.travelBuffer=0;
  config.workDays=Array.from({length:7},()=>({enabled:true,start:'08:00',end:'18:00'}));
  config.locations.forEach(place=>place.windows=[{days:[0,1,2,3,4,5,6],start:'08:00',end:'18:00'}]);
  return config;
}
export const open=(id,start='09:00',end='17:00',location='A',coachId='coach1',day=date)=>({id,coachId,date:day,start,end,location,booked:false,note:'PRIVATE-SUPPLY',unknown:{keep:true}});
// Explicit synthetic admission catalogue for these scenarios, independent of
// supply. No production fallback, no inferred/merged/all-day sessions.
export const sessions = ['2035-01-01', '2035-01-06', '2035-01-07', date].flatMap(day =>
  ['rink-a', 'rink-b'].map(rinkId => ({ id: `synthetic-${day}-${rinkId}`, rinkId,
    date: day, start: '08:00', end: '20:00', active: true, name: 'Synthetic practice', price: 15 })));
// The student controller negotiates a Jan9 noon move; its admission is an
// explicit fixture fact, not inferred from that request or its open supply.
sessions.push({id:'synthetic-negotiation-jan9',rinkId:'rink-a',date:'2035-01-09',start:'12:00',end:'13:00',active:true,name:'Synthetic noon practice',price:15});
export function setup(extra={}) {
  const data={freestyleSessions:copy(sessions),rinks:[{id:'rink-a',name:'A',active:true},{id:'rink-b',name:'B',active:true}],rinkPermissions:['coach1','coach2'].flatMap(coachId=>['rink-a','rink-b'].map(rinkId=>({id:`${coachId}-${rinkId}`,coachId,rinkId,status:'approved'}))),coachProfiles:{coach1:profile(),coach2:profile('Other')},slots:[open('open1'),open('open2','09:00','17:00','A','coach2')],scheduling:{configs:{coach1:config(),coach2:config()}},...extra};
  const store=memoryStore(data,users);let serial=0;
  const service=createDomainService({store,timeZone:'America/Phoenix',idFactory:()=>`new-${++serial}`});
  const command=(actor,type,payload,options={})=>service.execute(typeof actor==='string'?store.findUserById(actor):actor,{id:options.id||`cmd-${++serial}`,expectedRevision:options.revision??store.readWorkspace().revision,type,payload},options.now||now);
  return {store,service,command};
}
