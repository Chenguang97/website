import assert from 'node:assert/strict';
import { buildCoachAvailabilityPayload } from '../js/coach/availability/service-payload.js';
const clock={today:'2035-01-08',now:{getHours:()=>8,getMinutes:()=>0,getSeconds:()=>1}};
const own={coachId:'c',date:clock.today,start:'08:01',end:'09:00',location:'Zoom'};
const source={slots:[{...own,id:'keep',booked:false,unknown:{keep:true}}, {...own,id:'booking',booked:true,student:{email:'private'}}, {...own,id:'history',booked:true,status:'Cancelled'}, {...own,id:'started',start:'08:00'}, {...own,id:'past',date:'2035-01-07'}, {...own,id:'foreign',coachId:'other'}], scheduling:{ configs:{},generatedConfigFingerprints:{},suggestions:[],
 locks:[{...own,id:'lock',kind:'rest',source:'manual',unknown:1},{...own,id:'ongoing',start:'07:00',end:'10:00'}],
 blocks:[{...own,id:'prep',kind:'online-preparation',purpose:'preparation',origin:'A',destination:'B',unknown:{v:1}}],
 templates:[{id:'weekly',coachId:'c',days:[0],start:'09:07',end:'10:13',effectiveStart:'2035-01-01',effectiveEnd:'2035-02-01',unknown:1}],
 dateOverrides:[{coachId:'c',date:clock.today,id:'basis',kind:'optimization-basis',ranges:[{start:'08:00',end:'12:00',location:'Zoom'}]},{coachId:'c',date:clock.today,id:'lunch',kind:'lunch-policy',lunch:{mode:'none'}}]},
 blockedExceptions:[{...own,id:'block',reason:'retained server metadata',note:'separate note',unknown:1},{...own,id:'oldblock',start:'07:00'}]};
const before=JSON.stringify(source),config={onlinePreparationMinutes:0,unknown:1};
const result=buildCoachAvailabilityPayload(source,'c',config,clock);
assert.equal(JSON.stringify(source),before);
assert.deepEqual(result.openSlots,[{id:'keep',date:clock.today,start:'08:01',end:'09:00',location:'Zoom'}]);
assert.equal(result.planning.templates[0].unknown,1);
assert.equal(result.planning.templates[0].effectiveEnd,'2035-02-01');
assert.deepEqual(result.planning.blocks,source.scheduling.blocks);
assert.deepEqual(result.planning.dateOverrides,source.scheduling.dateOverrides);
assert.deepEqual(result.planning.locks.map(row=>row.id),['lock']);
assert.deepEqual(result.blockedExceptions,[{id:'block',date:clock.today,start:'08:01',end:'09:00',note:'separate note',reason:'retained server metadata'}]);
assert.deepEqual(Object.keys(result.planning),['locks','blocks','templates','dateOverrides']);
assert.strictEqual(result.config,config);
// Provenance travels as optional metadata; locked/manual rows use the same
// transport boundary without leaking lock flags or untrusted price snapshots.
const provenanceSource = {
  ...source,
  slots: [
    { ...own, id: 'generated', planningSource: 'generated', note: 'generated note', lessonPrice: 999, unknown: 1 },
    { ...own, id: 'manual', planningSource: 'manual', locked: true, lessonPrice: 888, student: { email: 'private' } },
    { ...own, id: 'legacy' },
    { ...own, id: 'booked-generated', planningSource: 'generated', booked: true },
  ],
};
const provenanceBefore = JSON.stringify(provenanceSource);
const provenancePayload = buildCoachAvailabilityPayload(provenanceSource, 'c', config, clock);
assert.deepEqual(provenancePayload.openSlots, [
  { id: 'generated', date: clock.today, start: '08:01', end: '09:00', location: 'Zoom', note: 'generated note', planningSource: 'generated' },
  { id: 'manual', date: clock.today, start: '08:01', end: '09:00', location: 'Zoom', planningSource: 'manual' },
  { id: 'legacy', date: clock.today, start: '08:01', end: '09:00', location: 'Zoom' },
]);
assert.equal(JSON.stringify(provenanceSource), provenanceBefore);
console.log('Coach payload PASS: full own future supply, stable IDs, booked/history/past/ongoing excluded, template range/metadata + special basis/lunch/prep preserved, no source mutation.');
console.log('Coach provenance PASS: generated + locked manual transmitted, legacy omission preserved, booked rows and price/student/unknown fields excluded.');

// The payload is frozen from its explicit snapshot, never another/global owner.
const scope = { mode: 'weekly', start: '2035-01-01', end: null };
const scopedSnapshot = { ...source, scheduling: { ...source.scheduling, editingScopes: { c: scope, other: { mode: 'dates', start: '2035-02-01', end: '2035-02-02' } } } };
const capturedPayload = buildCoachAvailabilityPayload(scopedSnapshot, 'c', config, clock);
assert.deepEqual(capturedPayload.editingScope, scope);
assert.equal(Object.hasOwn(result, 'editingScope'), false, 'A legacy snapshot omits the optional field');
assert.equal(Object.hasOwn(capturedPayload.openSlots[0], 'weeklyTemplateId'), false);
scope.end = '2035-01-31';
assert.equal(capturedPayload.editingScope.end, null, 'Captured DTO is independent of later mutable fixture edits');
