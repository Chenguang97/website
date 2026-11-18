import { reviewOptimizationInput } from "../js/domain/scheduling-context.mjs";
function previewDay(owner, coachId, date, config, now) { const [input] = owner.getCoachOptimizationInputs(coachId, [date], config, now); return { input, day: reviewOptimizationInput(input) }; }
import assert from 'node:assert/strict';
import { createOwnerApp, plain, slotKey } from './fixtures/core-owner-harness.mjs';
import { createSchedulingConfig, schedulingConfigFingerprint } from '../js/domain/scheduling-config.mjs';
const { api, failures, stored } = createOwnerApp();
const coachId = 'maya', date = '2035-01-08';
const record = (id,start,end,location,booked=true) => ({ id, coachId, date, start, end, location, availabilityLocation: location, booked, status: booked ? 'Booked' : undefined, lessonPrice: 98, unknown: { unchanged: [1,2] } });
const fixed = [record('before','09:00','10:00','Polar Ice Rink'),record('zoom','10:10','11:00','Zoom')];
api.fixture.installDraftSlots([...fixed,record('open','14:00','15:00','Polar Ice Rink',false)]);
const old = createSchedulingConfig(['Polar Ice Rink']); old.workHoursSource='availability'; old.enabled=true; delete old.onlinePreparationMinutes;
api.setSchedulingConfig(coachId,old);
assert(api.publishAvailabilityDraft().ok);
assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,0);
const baseline=api.readScheduleState(), facts=JSON.stringify(baseline.publishedSlots.filter(item=>item.booked));
api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:15});
assert(api.readAvailabilityChanges().dirty);
assert.notEqual(schedulingConfigFingerprint(api.getSchedulingConfig(coachId)),schedulingConfigFingerprint(old));
assert(previewDay(api,coachId,date,api.getSchedulingConfig(coachId)).day.issues.some(issue=>issue.code==='online-preparation'));
assert(api.undoAvailabilityDraft().ok); assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,0);
api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:10});
const view=api.readScheduleState();
for(const value of [-1,0.5,NaN,'bad','',null,false]) {
 const result=api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:value});
 assert.equal(result.ok,false); assert.match(result.message,/线上课前准备/); assert.strictEqual(api.readScheduleState(),view);
}
failures.add(slotKey);
const draft=api.readScheduleState(), history=JSON.stringify(api.fixture.inspect().undoStack);
assert.equal(api.publishAvailabilityDraft().ok,false);
assert.strictEqual(api.readScheduleState(),draft);assert.equal(JSON.stringify(api.fixture.inspect().undoStack),history);
failures.clear();assert(api.publishAvailabilityDraft().ok);
const reloaded = createOwnerApp(stored).api;
assert.equal(reloaded.getSchedulingConfig(coachId).onlinePreparationMinutes, 10);
assert.deepEqual(plain(reloaded.readScheduleState().publishedSlots.filter(item=>item.booked)), JSON.parse(facts));
const persisted=stored.get(slotKey);assert(persisted.includes('onlinePreparationMinutes'));
api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:99});
api.cancelAvailabilityDraft();assert.equal(api.getSchedulingConfig(coachId).onlinePreparationMinutes,10);
api.setPlanningPreviewDraft({basis:'old',days:[],config:api.getSchedulingConfig(coachId)});
const rev=api.readScheduleRevision();api.setSchedulingConfig(coachId,{...api.getSchedulingConfig(coachId),onlinePreparationMinutes:11});assert(api.readScheduleRevision()>rev);
assert.equal(JSON.stringify(api.readScheduleState().publishedSlots.filter(item=>item.booked)),facts);
assert.equal(JSON.parse(persisted).scheduling.configs.maya.onlinePreparationMinutes,10);
// The canonical booking operation consults published preparation and cannot sell it.
const lesson=api.getBookingLessonOptions(coachId).find(item=>item.duration===30);
const occupied=record('prep-overlap','10:15','10:45','Zoom',false);
api.receivePublishedSchedule({slots:[{...fixed[0],end:"10:10"},occupied],scheduling:baseline.publishedScheduling,blockedExceptions:[]});
api.fixture.installDraftPlanning({...plain(api.readScheduleState().scheduling),configs:{maya:{...old,onlinePreparationMinutes:10}}});
assert(api.publishAvailabilityDraft().ok);
const beforeBooking=JSON.stringify(api.readScheduleState().publishedSlots);
const result=api.bookLesson({slotId:occupied.id,lessonId:lesson.id,student:{name:'QA'},location:'Zoom'},new Date('2035-01-01T00:00:00Z'));
assert.equal(result.ok,false);assert.equal(result.scheduling.issue.code,"online-preparation");assert.match(result.message,/已有预约重叠|准备时间不足/);assert.equal(JSON.stringify(api.readScheduleState().publishedSlots),beforeBooking);
console.log('Zoom owner PASS: old missing-zero, nonzero fingerprint/revision, draft undo/cancel/publish/failure/retry, invalid values rejected, canonical booking guard and unchanged booking identity/time/price/unknown fields.');

{
  // A previously started AUTO block is retained by the existing future-only
  // policy; a future AUTO block is removed by the controller regression test.
  const { api: owner } = createOwnerApp();
  const scope = { mode: 'dates', start: date, end: date };
  const online = record('history-online','12:00','13:00','Zoom');
  owner.fixture.installDraftSlots([record('underlying','08:00','18:00','Polar Ice Rink',false),online]);
  owner.setSchedulingConfig(coachId,{...old,onlinePreparationMinutes:10});
  assert(owner.publishAvailabilityDraft().ok);
  const initial = previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-01T07:00:00'));
  assert.notEqual(initial.day.feasible,false);
  owner.applyAvailabilityOptimization(coachId,owner.getSchedulingConfig(coachId),[initial.day],scope);
  assert(owner.publishAvailabilityDraft().ok);
  const prep = owner.readScheduleState().scheduling.blocks.find(block=>block.source==='online-preparation');
  assert(prep);
  owner.setSchedulingConfig(coachId,{...owner.getSchedulingConfig(coachId),onlinePreparationMinutes:0});
  const next = previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-08T11:55:00'));
  assert.equal(next.input.notBefore,715);
  assert.notEqual(next.day.feasible,false);
  assert(!next.day.blocks.some(block=>block.source==='online-preparation' && !block.locked));
  owner.applyAvailabilityOptimization(coachId,owner.getSchedulingConfig(coachId),[next.day],scope);
  assert.deepEqual(plain(owner.readScheduleState().scheduling.blocks.find(block=>block.id===prep.id)),plain(prep));
  assert.deepEqual(plain(owner.readScheduleState().slots.find(slot=>slot.id===online.id)),online);
}
console.log('Zoom started occupancy PASS: preparation 10→0 retains already-started original occupancy without new retrospective blocks.');

{
  const { api: owner } = createOwnerApp();
  owner.fixture.installDraftSlots([record('started-open','08:00','08:15','Polar Ice Rink',false),record('future-open','09:00','18:00','Polar Ice Rink',false),record('future-online','08:15','09:00','Zoom')]);
  owner.setSchedulingConfig(coachId,{...old,onlinePreparationMinutes:10});
  const result = previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-08T08:06:00'));
  assert.equal(result.input.currentMinute,486);
  assert.equal(result.input.notBefore,495);
  assert(result.day.issues.some(issue=>issue.code==='online-preparation'));
}
console.log('Zoom runtime cutoff PASS: complete operation input carries actual currentMinute separately from frozen-supply notBefore.');

{
  const { api: owner } = createOwnerApp();
  owner.fixture.installDraftSlots([record('work','08:00','08:05','Polar Ice Rink',false),record('later','09:00','18:00','Polar Ice Rink',false),record('next-minute-online','08:05','09:00','Zoom')]);
  owner.setSchedulingConfig(coachId,{...old,onlinePreparationMinutes:10});
  const result = previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-08T08:04:30'));
  assert.equal(result.input.currentMinute,484);
  assert.equal(result.input.notBefore,485);
  assert(result.day.issues.some(issue=>issue.code==='online-preparation'));
}
console.log('Zoom second rounding PASS: existing minute-ceiling cutoff does not grandfather a lesson that starts next minute.');

for (const [gap, minute] of [[20,'07:00:00'],[20,'11:55:00']]) {
  const { api: owner } = createOwnerApp(); const scope={mode:'dates',start:date,end:date};
  const online=record('gap-online','12:00','13:00','Zoom');
  owner.fixture.installDraftSlots([record('supply','08:00','18:00','Polar Ice Rink',false),online]);
  owner.setSchedulingConfig(coachId,{...old,sameRinkGap:gap,onlinePreparationMinutes:10});
  assert(owner.publishAvailabilityDraft().ok);
  const first=previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-01T07:00:00'));
  owner.applyAvailabilityOptimization(coachId,owner.getSchedulingConfig(coachId),[first.day],scope);assert(owner.publishAvailabilityDraft().ok);
  const original=owner.readScheduleState().scheduling.blocks.find(block=>block.source==='online-preparation');assert(original);
  owner.setSchedulingConfig(coachId,{...owner.getSchedulingConfig(coachId),onlinePreparationMinutes:0});
  const second=previewDay(owner,coachId,date,owner.getSchedulingConfig(coachId),new Date('2035-01-08T'+minute));
  assert.notEqual(second.day.feasible,false);assert(!second.day.blocks.some(block=>block.source==='online-preparation' && !block.locked));
  owner.applyAvailabilityOptimization(coachId,owner.getSchedulingConfig(coachId),[second.day],scope);
  if (minute==='07:00:00') {
    assert(!owner.readScheduleState().scheduling.blocks.some(block=>block.source==='online-preparation' && !block.locked));
    assert(owner.readScheduleState().scheduling.blocks.some(block=>block.source==='online-class-gap'));
  } else {
    assert.deepEqual(plain(owner.readScheduleState().scheduling.blocks.find(block=>block.id===original.id)),plain(original));
    assert(!second.day.blocks.some(block=>block.source==='online-class-gap'));
  }
  assert.deepEqual(plain(owner.readScheduleState().slots.find(slot=>slot.id===online.id)),online);
}
console.log('Zoom gap cleanup PASS: prep0 retains a newly derived class gap, never a future stale preparation or duplicate over started occupancy.');
