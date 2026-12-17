import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as css from 'css-tree';
import { page } from './coach-editor-support/page.mjs';
const names=['Alexandria Catherine Montgomery','Ava Patel With A Complete Long Family Name','Student With A VeryLongUnbrokenFamilyNameABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const p=await page({configure(b){b.store.transaction(()=>{const x=b.store.readWorkspace();x.data.slots=names.map((name,i)=>({id:`named-${i}`,coachId:'coach1',date:'2035-01-08',start:['02:30','10:00','23:30'][i],end:['03:00','10:30','24:00'][i],location:'Zoom',booked:true,student:{id:`legacy-${i}`,name,email:`legacy-${i}@test`},lessonName:'Existing lesson',lessonPrice:60,status:'Booked',unknown:{keep:i}}));b.store.writeWorkspace({expectedRevision:x.revision,data:x.data});});}});
try{
 const {d,w,api,backend,commands}=p,node=id=>{const n=d.getElementById(id);assert(n,id);return n};
 assert.equal(d.getElementById('openBlockDialog'),null,'Retired shortcut is absent, without a replacement jump');
 assert.equal(d.querySelector('.coach-booking-feedback-bar'),null,'Retired highlighted bar is absent');
 assert(node('toggleExceptionCalendarHours').closest('#bookingCalendarSection'));
 assert.equal(node('coachCalendarFilterSummary').closest('.coach-booking-calendar-tools').getAttribute('aria-label'),'预约日历工具');
 assert(node('coachBookingActionStatus'),'Existing service result/error presenter remains reachable');
 assert(node('blockDialog'),'Underlying existing exception dialog/model is retained');
 d.querySelector('[data-coach-panel="bookingsPanel"]').click();
 node('exceptionCalendarWeekStart').value='2035-01-08';api.render.renderCoachPage();
 const calendar=node('exceptionDragCalendar'),summary=node('coachBookingStudentSummary');
 assert.equal(node('coachCalendarFilterSummary').textContent,'本周共 3 条预约');
 assert.equal(+calendar.dataset.rangeStart,150);assert.equal(+calendar.dataset.rangeEnd,1440);
 assert(d.getElementById('scheduleLegend').textContent.includes('不可预约'),'State legend remains intact');
 const before=JSON.stringify(backend.store.readWorkspace()),commandsBefore=commands.length;
 const ids=()=>[...d.querySelectorAll('#coachSlots [data-slot-id]')].map(n=>n.dataset.slotId).sort();
 const trigger=()=>node('coachBookingStudentTrigger').click(),apply=()=>d.querySelector('[data-student-action="apply"]').click();
 assert.equal(summary.textContent,'全部学生');trigger();
 const options=[...d.querySelectorAll('#coachBookingStudentOptions input[data-student-key]')];assert.equal(options.length,3);
 const keys=options.map(n=>n.dataset.studentKey),nameFor=key=>d.querySelector(`label[data-student-key="${key}"] strong`).textContent;
 const selectedNames=keys.map(nameFor);assert.deepEqual([...selectedNames].sort(),[...names].sort());
 const select=key=>d.querySelector(`input[data-student-key="${key}"]`).click();
 select(keys[1]);assert.equal(ids().length,3,'Changes remain draft before Apply');apply();
 assert.equal(summary.textContent,[selectedNames[0],selectedNames[2]].join('\n'));assert(!/另|…|\.\.\.|已选/.test(summary.textContent));
 const filtered=ids();assert.equal(filtered.length,2);
 for(const view of ['bookingListSection','bookingCalendarSection']){d.querySelector(`[data-booking-section="${view}"]`).click();assert.deepEqual(ids(),filtered);assert.equal(summary.textContent,[selectedNames[0],selectedNames[2]].join('\n'));const detailIds=[...calendar.querySelectorAll('.coach-calendar-booking[data-slot-id]')].map(n=>n.dataset.slotId).sort();assert.deepEqual(detailIds,filtered);}
 trigger();select(keys[2]);apply();assert.equal(summary.textContent,selectedNames[0],'Single selection displays the complete name');assert.equal(ids().length,1);
 trigger();d.querySelector('[data-student-action="clear-draft"]').click();apply();assert.equal(summary.textContent,'未选学生');assert.equal(node('coachCalendarFilterSummary').textContent,'本周共 0 条预约');assert.equal(ids().length,0);assert.equal(calendar.querySelectorAll('.coach-calendar-booking[data-slot-id]').length,0);
 trigger();d.querySelector('[data-student-action="select-matches"]').click();apply();assert.equal(summary.textContent,'全部学生');assert.equal(ids().length,3);
 node('toggleExceptionCalendarHours').click();assert.deepEqual(p.errors,[]);assert.equal(node('toggleExceptionCalendarHours').textContent,'收起全天');assert.equal(+calendar.dataset.rangeStart,0);assert.equal(+calendar.dataset.rangeEnd,1440);node('toggleExceptionCalendarHours').click();assert.equal(+calendar.dataset.rangeStart,150);assert.equal(+calendar.dataset.rangeEnd,1440);
 assert.equal(JSON.stringify(backend.store.readWorkspace()),before);assert.equal(commands.length,commandsBefore,'Filtering/view/hour toggles send no business command');assert.deepEqual(p.errors,[]);
 // Check the actual loaded styles' selector cascade, including compact list and request contexts.
 const effective=(element,property)=>{let best=null;for(const file of ['css/coach-profile.css','css/coach-workspace.css','css/coach-service.css']){const sheet=css.parse(fs.readFileSync(file,'utf8'));css.walk(sheet,{visit:'Rule',enter(rule){if(rule.prelude?.type!=='SelectorList')return;rule.prelude.children.forEach(selector=>{let matches=false;try{matches=element.matches(css.generate(selector))}catch{}if(!matches)return;let id=0,cls=0,tag=0;css.walk(selector,{enter(n){if(n.type==='IdSelector')id++;if(['ClassSelector','AttributeSelector','PseudoClassSelector'].includes(n.type))cls++;if(n.type==='TypeSelector')tag++}});const score=id*100+cls*10+tag;rule.block.children.forEach(n=>{if(n.type==='Declaration'&&n.property===property&&(!best||score>=best.score))best={score,value:css.generate(n.value)}})})}})}return best?.value;};
 for(const view of ['list','calendar','requests']){d.querySelector('.bookings-panel').dataset.bookingView=view;assert.equal(effective(summary,'white-space'),'pre-line');assert.equal(effective(summary,'text-overflow'),undefined,'No remaining ellipsis branch');assert.equal(effective(node('coachBookingStudentTrigger'),'height'),'auto');}
 assert.equal(effective(node('coachCalendarFilterSummary'),'font-weight'),'400');
}finally{p.dom.window.close()}
console.log('Followup F PASS: removed shortcut/bar without losing exception/legend/status; zero/three statistics, real picker all/single/full partial names, list+calendar actual filtering, none/re-all, 02:30/24:00 and real hour toggle, no commands/data changes, multiline/no-ellipsis/auto-height cascade. DOM/CSS evidence; independent browser geometry pending.');
