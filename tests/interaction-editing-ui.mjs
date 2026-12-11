import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { calendarUI } from './fixtures/calendar-ui.mjs';
const plain=value=>JSON.parse(JSON.stringify(value));
const weekly={mode:'weekly',start:'2035-01-08',end:'2035-01-22'};
const p=await page({configure(b){b.store.transaction(()=>{const x=b.store.readWorkspace();x.data.slots=['2035-01-08','2035-01-15','2035-01-22','2035-01-29'].map((date,i)=>({id:'source-'+i,coachId:'coach1',date,start:'09:00',end:'12:00',location:'Zoom',booked:false,note:'original',unknown:{retain:true}}));x.data.scheduling.editingScopes={coach1:weekly};x.data.scheduling.templates=[{id:'week',coachId:'coach1',effectiveFrom:weekly.start,effectiveUntil:weekly.end,workWeek:[{weekday:0,start:'09:00',end:'12:00',location:'Zoom'}]}];b.store.writeWorkspace({expectedRevision:x.revision,data:x.data});});b.command('s1','book',{slotId:'source-0',start:'10:00',lessonId:'l30'});}});
try{
 const {api,d,w,backend}=p,node=id=>d.getElementById(id),ui=calendarUI(w);
 d.querySelector('[data-coach-panel="availabilityPanel"]').click();
 const field=(id,value)=>{node(id).value=value;node(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
 field('calendarWeekStart','2035-01-08');ui.selectTool();
 node('toggleCalendarHours').click(); // Select arbitrary blank hours in a real full-day view.
 const cell=(day,minutes)=>node('dragCalendar').querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`);
 let hit;d.elementsFromPoint=()=>hit?[hit]:[];
 const ptr=(type,target,x,y)=>target.dispatchEvent(new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}));
 const select=(day,from,until)=>{hit=cell(day,from);assert(hit);ptr('pointerdown',hit,100,100);hit=cell(day,until-Number(hit.dataset.duration||30));assert(hit);ptr('pointermove',ui.calendar,100,150);ptr('pointerup',ui.calendar,100,150);ui.calendar.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));};
 const content=()=>JSON.stringify(api.owner.readScheduleState());
 const booked=plain(api.owner.readScheduleState().slots.find(row=>row.booked));
 const unchanged=content();select(1,780,840);assert.equal(content(),unchanged,'Selection is not a content edit');
 ui.context(cell(1,810));assert.equal(ui.action('edit').getAttribute('aria-disabled'),'false','Blank selection can be configured without selecting a rink tool');
 ui.action('edit').click();assert.equal(node('coachWorkTimeDialog').open,true);assert.equal(node('coachWorkTimeStart').value,'13:00');assert.equal(node('coachWorkTimeEnd').value,'14:00','Right click within selection retains its complete bounds');
 field('coachWorkTimeLocation','Zoom');node('coachWorkTimeMemo').value='selection note';node('coachWorkTimeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(node('coachWorkTimeDialog').open,false,node('coachWorkTimeMessage').textContent);
 assert(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-16'&&row.start==='13:00'&&row.note==='selection note'),'Weekly selected edit repeats inside actual scope');
 node('coachArrangementFree').click();const templates=JSON.stringify(api.owner.readScheduleState().scheduling.templates);
 select(0,510,690);ui.context(cell(0,570));ui.action('edit').click();
 assert.equal(node('coachWorkTimeStart').value,'08:30');assert.equal(node('coachWorkTimeEnd').value,'11:30');
 field('coachWorkTimeLocation','Zoom');node('coachWorkTimeMemo').value='mixed edit';const beforeEdit=content();node('coachWorkTimeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(node('coachWorkTimeDialog').open,false,node('coachWorkTimeMessage').textContent);
 assert.equal(JSON.stringify(api.owner.readScheduleState().scheduling.templates),templates);
 assert.deepEqual(plain(api.owner.readScheduleState().slots.find(row=>row.id===booked.id)),booked,'Mixed selection cannot alter lesson identity/price/student/unknown');
 ui.key('z',ui.calendar,{ctrlKey:true});assert.equal(content(),beforeEdit.replace(/"revision":\d+/,`"revision":${api.owner.readScheduleState().revision}`),'One undo restores entire selection edit');
 ui.context(cell(0,570));ui.action('redo').focus();
 assert.equal(ui.action('redo').getAttribute('aria-disabled'),'false');
 assert.equal(node('coachCalendarActionTooltip').textContent,'恢复上一步撤销的操作。');
 ui.action('redo').click();assert(api.owner.readScheduleState().slots.some(row=>row.note==='mixed edit'));
 // Copy includes only supply, never the established student's contact snapshot.
 select(0,510,690);ui.context(cell(0,570));ui.action('copy').click();
 cell(4,720).click(); // An older explicit target must not redirect a later selected-area action.
 select(2,780,960);ui.context(cell(2,840));assert.equal(ui.action('paste').getAttribute('aria-disabled'),'false');ui.action('paste').click();
 assert(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-10'&&row.note==='mixed edit'));
 assert.equal(api.owner.readScheduleState().slots.filter(row=>row.booked).length,1);
 const destination=api.owner.readScheduleState().slots.filter(row=>!row.booked&&row.date==='2035-01-10');
 assert(!destination.some(row=>row.start<'15:00'&&row.end>'14:30'),'Copied booking occupancy remains a blank rather than duplicating a lesson');
 assert(destination.every(row=>!row.studentUserId&&!row.student),'Copy/paste never copies booking contact or ownership');
 // Protected occupancy causes a real atomic rejection with no partial edits.
 api.owner.addAvailabilityBlocks([{id:'protected-rest',coachId:'coach1',date:'2035-01-10',start:'16:00',end:'17:00',reason:'protected'}]);api.render.renderCoachPage();
 select(2,930,1050);ui.context(cell(2,960));ui.action('edit').click();field('coachWorkTimeLocation','Zoom');const protectedBefore=content();node('coachWorkTimeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(node('coachWorkTimeDialog').open,true);assert.match(node('coachWorkTimeMessage').textContent,/锁定|休息|不可预约/);assert.equal(content(),protectedBefore);node('cancelCoachWorkTime').click();
 // The mode determines deletion; there are no second radios in the dialog.
 node('coachArrangementWeekly').click();field('calendarWeekStart','2035-01-15');select(0,540,570);ui.context(cell(0,540));ui.action('delete').click();
 assert.equal(node('coachCalendarDeleteDialog').open,true);assert.equal(d.querySelector('[name="calendarDeleteMode"]'),null);assert.match(node('coachCalendarDeleteSelection').textContent,/自2035年1月15日起.*每周一09:00–09:30/);assert.match(node('coachCalendarDeleteImpact').textContent,/2035年1月22日/);
 ui.confirmDelete();const closure=api.owner.readScheduleState().scheduling.dateOverrides.find(row=>row.kind==='availability-closure'&&row.recurrence==='weekly-from');assert.equal(closure.effectiveUntil,'2035-01-22');
 await api.availability.saveAvailabilityChanges();assert.equal(api.owner.readAvailabilityChanges().dirty,false);
 const query=date=>backend.service.availability(backend.store.findUserById('s1'),{coachId:'coach1',date},new Date('2035-01-01T15:00:00Z')).slots;
 assert(!query('2035-01-15').some(row=>row.start<'09:30'));assert(!query('2035-01-22').some(row=>row.start<'09:30'));assert(query('2035-01-29').some(row=>row.start==='09:00'),'Bounded closure never closes independent supply after expiry');
 await api.service.refreshCoachService();assert.deepEqual(plain(api.owner.readScheduleState().slots.find(row=>row.id===booked.id)),booked);
 node('coachArrangementFree').click();select(0,570,600);ui.context(cell(0,570));ui.action('delete').click();assert.match(node('coachCalendarDeleteImpact').textContent,/仅调整所选具体日期/);ui.confirmDelete();assert(api.owner.readScheduleState().scheduling.dateOverrides.some(row=>row.kind==='availability-closure'&&row.recurrence==='once'&&row.date==='2035-01-15'));
 assert.equal(node('coachArrangementWeekly').getAttribute('aria-describedby'),'coachWeeklyModeTip');assert.equal(node('coachWeeklyModeTip').textContent,'设置每周固定的开放时段，在生效日期范围内按周重复。');assert.equal(node('coachFreeModeTip').textContent,'仅调整所选日期的开放时段，不影响每周规则及其他日期。');
 assert.deepEqual(p.errors,[]);console.log('Interaction editing UI PASS: actual role pointer/selection/inside context/edit blank+mixed/booked/copy/paste/protected rest/atomic undo+redo, mode deletion/finite expiry/real mock-service save+refresh/query, accessible mode descriptions. NO browser/TCP.');
}finally{p.dom.window.close();}
