import assert from 'node:assert/strict';
import { page, tick } from './coach-editor-support/page.mjs';
import { date } from './product-domain-support/fixture.mjs';
const plain=value=>JSON.parse(JSON.stringify(value));
const p=await page({configure(b){
 b.store.transaction(()=>{
  const snapshot=b.store.readWorkspace();
  snapshot.data.scheduling.templates=[{id:'service-week',coachId:'coach1',effectiveFrom:date,effectiveUntil:'2035-01-31',workWeek:[{weekday:0,start:'14:07',end:'15:13',location:'Zoom'}]}];
  b.store.writeWorkspace({expectedRevision:snapshot.revision,data:snapshot.data});
 });
 b.command('s1','book',{slotId:'open1',start:'09:00',lessonId:'l30',location:'A'});
}});
try {
 const {d,w,api,backend,commands}=p;
 d.querySelector('[data-coach-panel="availabilityPanel"]').click();
 const field=(id,value)=>{const node=d.getElementById(id);if(node.type==='checkbox')node.checked=Boolean(value);else node.value=value;node.dispatchEvent(new w.Event('change',{bubbles:true}));};
 const scope=()=>plain(api.owner.readCoachAvailabilityScope('coach1'));
 assert.equal(commands.length,0,'Initial GET/mount sends no business commands');
 const booking=plain(backend.store.readWorkspace().data.slots.find(row=>row.booked));
 assert.equal(d.getElementById('coachPlannerTo').value,'2035-01-31');
 field('coachPlannerLongTerm',true);assert.equal(scope().end,null);assert.equal(commands.length,0,'Scope inputs remain a local draft until explicit Save');
 p.reject();await api.availability.saveAvailabilityChanges();
 assert.equal(api.owner.readAvailabilityChanges().dirty,true,'Rejected service publication retains draft');
 assert.equal(scope().end,null);assert.notEqual(d.getElementById('coachSaveLabel').textContent,'已保存');
 // A held response acknowledges only the frozen submitted scope, never a later edit.
 const release=p.hold();const saving=api.availability.saveAvailabilityChanges();await tick();
 const submitted=plain(commands.at(-1));assert.equal(submitted.type,'publish-availability');assert.equal(submitted.payload.editingScope.end,null);
 field('coachPlannerLongTerm',false);field('coachPlannerTo','2035-02-15');
 release();await saving;
 assert.equal(api.owner.readCoachAvailabilityScope('coach1','published').end,null);
 assert.equal(scope().end,'2035-02-15');assert.equal(d.getElementById('coachPlannerTo').value,'2035-02-15');
 assert.equal(api.owner.readAvailabilityChanges().dirty,true,'Late ACK retains later scope and history');
 assert.equal(submitted.payload.editingScope.end,null);
 await api.availability.saveAvailabilityChanges();
 assert.equal(api.owner.readAvailabilityChanges().dirty,false);
 assert.equal(backend.store.readWorkspace().data.scheduling.editingScopes.coach1.end,'2035-02-15');
 await api.service.refreshCoachService();assert.equal(d.getElementById('coachPlannerLongTerm').checked,false);assert.equal(d.getElementById('coachPlannerTo').value,'2035-02-15');
 assert.deepEqual(plain(backend.store.readWorkspace().data.slots.find(row=>row.id===booking.id)),booking);
 assert.deepEqual(p.errors,[]);
 console.log('Long-term service UI PASS: true role/client/owner/mock-transport/backend, rejected publish remains dirty, snapshot editingScope payload, late ACK preserves later scope, second Save/refresh restores deadline and established booking facts. Not HTTP/SQLite/native-browser evidence.');
} finally {p.dom.window.close();}

const pending = await page({ pending: true });
try {
 const initial = JSON.stringify(pending.api.owner.readScheduleState());
 const endMode = pending.d.getElementById('coachPlannerLongTerm');
 endMode.checked = true; endMode.dispatchEvent(new pending.w.Event('change', { bubbles: true }));
 assert.equal(JSON.stringify(pending.api.owner.readScheduleState()), initial, 'Pending coach cannot submit even a hidden scope change');
 assert.equal(pending.commands.length, 0);
 assert.match(pending.d.getElementById('coachEditingRangeError').textContent, /待审核/);
} finally { pending.dom.window.close(); }
