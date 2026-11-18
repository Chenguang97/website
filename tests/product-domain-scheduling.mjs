import assert from 'node:assert/strict';
import { setup, open, profile, config, date, now } from './product-domain-support/fixture.mjs';
import { signature } from '../server/product/business-values.mjs';
const booked=(id,start,end,location,studentUserId='s2')=>({id,coachId:'coach1',date,start,end,location,booked:true,status:'Booked',studentUserId,student:{name:'Other',email:'other@test.local'},lessonId:'historic',lessonPrice:123,unknown:{keep:true}});
function onlineScenario({aEnd='09:30',zStart='10:00',zEnd='10:30',bStart,minutes,prep=0,gap=0}) {
  const rules=config();rules.onlinePreparationMinutes=prep;rules.sameRinkGap=gap;
  rules.travelRules=minutes===undefined?[]:[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes}];
  const p=profile();p.lessonOptions.push({id:'online',name:'Online minutes',duration:Number(zEnd.slice(0,2))*60+Number(zEnd.slice(3))-Number(zStart.slice(0,2))*60-Number(zStart.slice(3)),price:37.25});
  return setup({coachProfiles:{coach1:p,coach2:profile()},slots:[booked('a','09:00',aEnd,'A'),open('z',zStart,zEnd,'Zoom'),...(bStart?[booked('b',bStart,'12:00','B')]:[])],scheduling:{configs:{coach1:rules}}});
}
for(const [options,code]of [
 [{zStart:'14:30',zEnd:'15:00'},null],
 [{zStart:'09:40',zEnd:'10:00',bStart:'10:30'},'route-missing'],
 [{zStart:'09:45',zEnd:'10:00',bStart:'10:20',minutes:30},'route-insufficient'],
 [{zStart:'10:00',zEnd:'10:30',bStart:'10:40',minutes:30},null],
 [{zStart:'09:40',zEnd:'10:00',bStart:'10:30',minutes:30},null],
 [{zStart:'10:00',zEnd:'10:30',bStart:'10:40',minutes:30,prep:10},'route-insufficient'],
 [{zStart:'10:10',zEnd:'10:30',bStart:'10:40',minutes:30,prep:10},null],
 [{aEnd:'10:00',zStart:'10:09',zEnd:'10:39',prep:10},'online-preparation'],
 [{aEnd:'10:00',zStart:'10:09',zEnd:'10:39',gap:10},'class-gap'],
]) {
  const {command,store}=onlineScenario(options);const before=signature(store.inspect());
  if(code) {assert.throws(()=>command('s1','book',{slotId:'z',lessonId:'online'}),error=>error.code===code,JSON.stringify(options));assert.equal(signature(store.inspect()),before);}
  else {const result=command('s1','book',{slotId:'z',lessonId:'online'});assert.equal(store.readWorkspace().data.slots.find(row=>row.id===result.result.bookingId).lessonPrice,37.25);assert(!store.readWorkspace().data.scheduling.blocks.some(block=>block.kind==='commute'&&[block.from,block.to].includes('Zoom')));}
}
{
 const {store,service,command}=setup();
 const before=signature(store.inspect());
 const preview=service.preview(store.findUserById('c1'),{dates:[date],expectedRevision:0},now);
 assert(preview.days.length);assert.equal(signature(store.inspect()),before,'Preview does not persist');
 const token=command('s1','book',{slotId:'open1',lessonId:'l30'}).result.undoToken;
 const after=signature(store.inspect());
 assert.throws(()=>command('s1','undo-booking',{token},{revision:0}),error=>error.code==='revision-conflict');assert.equal(signature(store.inspect()),after);
 command('c1','publish-availability',{openSlots:[{id:'edited',date,start:'09:30',end:'15:00',location:'A'}]});
 const edited=signature(store.inspect());
 assert.throws(()=>command('s1','undo-booking',{token}),error=>error.code==='undo-conflict');assert.equal(signature(store.inspect()),edited);
}
{
 const rules=config();rules.onlinePreparationMinutes=10;
 const online={...booked('reserved-z','08:10','09:00','Zoom'),studentUserId:'s1'};
 const existing={id:'reserved-prep',coachId:'coach1',date,start:'08:00',end:'08:10',kind:'rest',source:'online-preparation',relatedBookingIds:['reserved-z'],locked:true,unknown:{keep:2}};
 const {store,service}=setup({slots:[open('early','08:00','08:05'),open('future','09:00','18:00'),online],scheduling:{configs:{coach1:rules},blocks:[existing]}});
 const snapshot=signature(store.inspect());
 const result=service.preview(store.findUserById('c1'),{dates:[date]},new Date(date+'T15:05:00Z'));
 assert.notEqual(result.days[0].feasible,false);
 assert.equal(result.days[0].blocks.filter(row=>row.id===existing.id).length,1);
 assert.equal(result.days[0].blocks.find(row=>row.id===existing.id).originalSource,'online-preparation');
 assert.equal(signature(store.inspect()),snapshot);
}
{
 const rules=config();rules.lunch={mode:'flexible',start:'12:00',end:'13:00',duration:30};
 const {command,store}=setup({slots:[open('new','12:00','12:30'),booked('fixed','12:30','13:00','A')],scheduling:{configs:{coach1:rules}}});
 const before=signature(store.inspect());assert.throws(()=>command('s1','book',{slotId:'new',lessonId:'l30'}),e=>e.code==='lunch');assert.equal(signature(store.inspect()),before);
}
console.log('Product server scheduling PASS: actual shared Zoom/travel/prep/gap/lunch checks, physical context before/after, continuous-trip failures, preview no-write/runtime preserved preparation and concurrent unsafe undo protection.');

{
 const rules=config();rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];rules.lunch={mode:'fixed',start:'10:00',end:'10:30',duration:30};
 const {command,store}=setup({slots:[booked('early','09:00','10:00','A'),open('new','11:00','11:30','B')],scheduling:{configs:{coach1:rules}}});
 command('s1','book',{slotId:'new',lessonId:'l30'});
 const blocks=store.readWorkspace().data.scheduling.blocks;
 const commute=blocks.find(block=>block.kind==='commute');assert(commute);assert.equal(commute.start,'10:30');assert.equal(commute.end,'11:00');
 assert(blocks.some(block=>block.source==='lunch'&&block.start==='10:00'&&block.end==='10:30'));
}
{
 const rules=config();rules.rests=[{days:[0,1,2,3,4,5,6],start:'10:00',end:'10:30'}];rules.travelRules=[{from:'A',to:'B',days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00',minutes:30}];
 const {command,store}=setup({slots:[booked('early','09:00','10:00','A'),open('new','11:00','11:30','B')],scheduling:{configs:{coach1:rules}}});
 command('s1','book',{slotId:'new',lessonId:'l30'});assert.equal(store.readWorkspace().data.scheduling.blocks.find(block=>block.kind==='commute').start,'10:30');
}
console.log('Product derived occupancy PASS: committed travel and mandatory fixed lunch/other rest use exactly the same occupied intervals as booking acceptance.');
