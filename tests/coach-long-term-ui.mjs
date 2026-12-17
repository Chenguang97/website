import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
const source = (await build({ stdin: { resolveDir: process.cwd(), contents: `
 export { changeCoachAvailabilityScope } from './js/core/availability-operations.js';
 export { saveAvailabilityChanges } from './js/coach/availability/actions.js';
 export { ready } from './js/coach-entry.js';
 export * as owner from './js/core/state.js';
 export { renderCoachPage } from './js/coach/render.js';
 export { initializeCoachApp } from './js/coach/app.js';
 export { undoAvailabilityChange, redoAvailabilityChange } from './js/coach/availability/undo.js';
 export { initializePlannerDatePickers } from './js/coach/availability/planner-date-picker.js';
 export { getPlanningScope } from './js/coach/availability/planner-state.js';
 export { buildCoachAvailabilityPayload } from './js/coach/availability/service-payload.js';
` }, bundle: true, write: false, format: 'iife', globalName: 'scopeTest' })).outputFiles[0].text;
async function mount(storage = {}) {
 const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
 const dom = new JSDOM(fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''), {
  url:'https://scope.test/coach/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc,
  beforeParse(w) {
   const NativeDate=w.Date;
   w.Date=class extends NativeDate { constructor(...args) {super(...(args.length?args:['2035-01-01T06:00:00-07:00']));} static now(){return new NativeDate('2035-01-01T06:00:00-07:00').getTime();} };
   w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
   w.HTMLElement.prototype.scrollIntoView=()=>{};
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
   w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
   w.confirm=()=>true;
   for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  }
 });
 const w=dom.window,d=w.document;installStaticServiceTransport(w);w.eval(source);await w.scopeTest.ready;
 d.querySelector('[data-coach-panel="availabilityPanel"]').click();
 return {dom,w,d,api:w.scopeTest,errors};
}
function saveAfterReview(instance) {
 const published = JSON.stringify(instance.api.owner.readScheduleState().publishedScheduling);
 instance.api.saveAvailabilityChanges();
 const message = instance.d.getElementById('formMessage').textContent;
 if (message.includes('已合并最新预约并保留编辑草稿')) {
  assert.equal(instance.api.owner.readAvailabilityChanges().dirty,true);
  assert.equal(JSON.stringify(instance.api.owner.readScheduleState().publishedScheduling),published,'Stale preflight does not publish before review');
  // A second explicit user Save after reviewing the rebase, never a product retry.
  instance.api.saveAvailabilityChanges();
 }
}
const p=await mount();let reloaded, empty, restoredDates;
try {
 const {w,d,api}=p, owner=api.owner;
 const field=(id,value,event='change')=>{const node=d.getElementById(id);if(node.type==='checkbox')node.checked=Boolean(value);else node.value=value;node.dispatchEvent(new w.Event(event,{bubbles:true}));};
 const read=()=>JSON.parse(JSON.stringify(owner.readCoachAvailabilityScope('maya')));
 const node=id=>d.getElementById(id);
 const originalBooking={id:'protected',coachId:'maya',date:'2035-01-05',start:'11:07',end:'11:39',location:'Zoom',booked:true,status:'Booked',lessonPrice:127,unknown:{retain:true}};
 const planning={...owner.readScheduleState().scheduling,locks:[],blocks:[],templates:[{id:'canonical-week',coachId:'maya',effectiveFrom:'2035-01-01',effectiveUntil:'2035-01-31',unknown:'retained',workWeek:[{weekday:0,start:'09:07',end:'10:13',location:'Zoom',note:'exact'}]}],dateOverrides:[],editingScopes:{}};
 owner.fixture.installRequests([]);owner.fixture.installDraftSlots([originalBooking]);owner.fixture.installDraftPlanning(planning);
 assert.equal(owner.publishAvailabilityDraft().ok,true);owner.fixture.clearHistory();api.renderCoachPage();
 assert.equal(node('coachPlannerTo').value,'2035-01-31','Existing finite template is never converted automatically');
 assert.equal(node('coachPlannerLongTerm').checked,false);
 const nativeGap=d.querySelector('[data-config="sameRinkGap"]');nativeGap.value='17';
 node('coachPlannerToTrigger').click();assert.equal(node('coachPlannerToPopover').hidden,false);
 node('coachPlannerLongTermLabel').click();
 assert.equal(node('coachPlannerLongTerm').checked,true,'Clickable native label checks the input');
 assert.equal(node('coachPlannerTo').value,'2035-01-31');
 assert.equal(node('coachPlannerToPopover').hidden,true,'Checking closes an already open end picker');
 assert.equal(node('coachPlannerToTrigger').disabled,true);
 for(const element of [node('coachPlannerTo'),node('coachPlannerToTrigger')]) {
   element.click();
   element.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true}));
   element.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true,cancelable:true}));
 }
 api.initializePlannerDatePickers().open('To');
 assert.equal(node('coachPlannerToPopover').hidden,true,'Disabled mouse/keyboard/programmatic paths cannot reopen the picker');
 assert.equal(read().end,null);assert.equal(node('coachPlannerToControl').hidden,false);assert.equal(node('coachPlannerTo').disabled,true);
 assert.equal(owner.readAvailabilityChanges().dirty,true);assert.equal(owner.readCoachAvailabilityScope('maya','published').end,'2035-01-31');
 field('coachPlannerLongTerm',true);
 api.undoAvailabilityChange();assert.equal(nativeGap.value,'17','Scope undo retains unrelated uncommitted native settings');assert.equal(read().end,'2035-01-31');assert.equal(node('coachPlannerLongTerm').checked,false);
 assert.equal(owner.readAvailabilityHistory().canUndo,false,'Same mode event is a no-op, scope undo is one step');
 api.redoAvailabilityChange();assert.equal(read().end,null);assert.equal(node('coachPlannerLongTerm').checked,true);
 const checkbox=node('coachPlannerLongTerm');checkbox.focus();
 const space=new w.KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true});checkbox.dispatchEvent(space);
 assert.equal(space.defaultPrevented,false,'Native Space activation is not intercepted by calendar shortcuts');
 // jsdom does not implement the keyboard default action; activate the native
 // checkbox explicitly after the unprevented Space. Parent verifies real Space.
 checkbox.click();assert.equal(checkbox.checked,false);assert.equal(node('coachPlannerTo').value,'2035-01-31');assert.equal(node('coachPlannerTo').disabled,false);
 node('coachPlannerLongTermLabel').click();assert.equal(checkbox.checked,true);

 assert.equal(node('coachPlannerScope'),null,'Primary mode selector is removed, not hidden');
 field('coachPlannerLongTerm',false);
 const finiteBeforeBlank=read();field('coachPlannerTo','');api.renderCoachPage();
 assert.equal(node('coachPlannerTo').value,'');assert.deepEqual(read(),finiteBeforeBlank);
 field('coachPlannerTo',finiteBeforeBlank.end);field('coachPlannerLongTerm',true);
 const beforeInvalid=JSON.stringify(owner.readScheduleState());
 field('coachPlannerFrom','invalid','input');api.renderCoachPage();assert.equal(node('coachPlannerFrom').value,'invalid');
 node('coachPlannerFrom').dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(JSON.stringify(owner.readScheduleState()),beforeInvalid);
 d.querySelector('[data-method="dropdownPanel"]').click();d.querySelector('.availability-day-add').click();
 assert.equal(node('coachWorkTimeDialog').open,false);assert.equal(d.activeElement,node('coachPlannerFrom'));
 field('coachPlannerFrom','2035-01-01');
 field('calendarWeekStart','2037-01-05');
 const scopeBeforeBrowse=read();const stateBeforeBrowse=JSON.stringify(owner.readScheduleState());
 node('nextCalendarWeek').click();node('previousCalendarWeek').click();assert.deepEqual(read(),scopeBeforeBrowse);assert.equal(JSON.stringify(owner.readScheduleState()),stateBeforeBrowse);
 assert(d.querySelector('#dropdownOpenSlots .availability-range-card')?.textContent.includes('09:07–10:13'),'Far weekly overview resolves the canonical long-term template');
 d.querySelector('[data-method="calendarPanel"]').click();assert([...d.querySelectorAll('.calendar-open-block')].some(row=>row.getAttribute('aria-label').includes('09:07–10:13')));
 const draftContents = () => JSON.stringify({ slots: owner.readScheduleState().slots, scheduling: owner.readScheduleState().scheduling });
 node('toggleCalendarHours').click(); // Explicit 24h canvas for the blank 10:30 target.
 const beforeDraw=draftContents();
 d.querySelector('#calendarRinkOptions [data-rink="Zoom"]').click();
 d.querySelector('#dragCalendar .calendar-cell[data-day-index="1"][data-minutes="630"]').click();
 assert.notEqual(draftContents(),beforeDraw,'Far-week draw receives the actual end:null scope');
 api.undoAvailabilityChange();assert.equal(draftContents(),beforeDraw,'One gesture undo restores the whole far-week draft');
 node('saveProfileChanges').click();
 assert.equal(owner.readAvailabilityChanges().dirty,false, node('formMessage').textContent);
 assert.equal(owner.readCoachAvailabilityScope('maya','published').end,null);
 assert.deepEqual(JSON.parse(JSON.stringify(owner.readScheduleState().slots.find(row=>row.id==='protected'))),originalBooking);
 const payload=api.buildCoachAvailabilityPayload(owner.readScheduleState(),'maya',owner.getSchedulingConfig());assert.equal(payload.editingScope.end,null);
 const differentSnapshot = { ...owner.readScheduleState(), scheduling: { ...owner.readScheduleState().scheduling, editingScopes: { maya: { mode: 'weekly', start: '2035-01-01', end: '2036-01-31' } } } };
 assert.equal(api.buildCoachAvailabilityPayload(differentSnapshot,'maya',owner.getSchedulingConfig()).editingScope.end, '2036-01-31', 'DTO uses supplied snapshot even while global owner remains long-term');
 assert.equal(read().end,null);
 const storage={...w.localStorage};reloaded=await mount(storage);
 assert.equal(reloaded.api.owner.readCoachAvailabilityScope('maya').end,null);assert.equal(reloaded.d.getElementById('coachPlannerLongTerm').checked,true);
 assert.equal(reloaded.d.getElementById('coachPlannerTo').value,'','A fresh long-term mount does not invent a local historical deadline');
 const reloadOwner=reloaded.api.owner;
 const initialReload=JSON.stringify(reloadOwner.readScheduleState());
 reloaded.d.getElementById('coachPlannerLongTermLabel').click();
 assert.equal(reloaded.d.getElementById('coachPlannerTo').value,'');assert.equal(reloaded.d.getElementById('coachPlannerTo').disabled,false);
 assert.equal(reloadOwner.readCoachAvailabilityScope('maya').end,null);
 reloaded.d.getElementById('saveProfileChanges').click();
 assert.equal(JSON.stringify(reloadOwner.readScheduleState()),initialReload,'An empty finite choice cannot save or alter the canonical long-term scope');
 assert.equal(reloadOwner.readAvailabilityChanges().dirty,false,'Uncommitted empty text does not create false dirty');
 reloaded.d.getElementById('coachPlannerLongTermLabel').click();
 assert.equal(reloadOwner.readAvailabilityChanges().dirty,false,'Returning to the saved long-term value is a real no-op');
 assert.equal(reloaded.d.getElementById('coachPlannerTo').value,'');

 // Persist dates, remount without a UI memory, then recover the true weekly
 // template through the safe target-mode reader rather than the dates deadline.
 // A legacy dates owner is seeded through its real core API, not a removed UI.
 assert.equal(reloaded.api.changeCoachAvailabilityScope('maya',{mode:'dates',start:'2035-01-01',end:'2035-01-31'}).ok,true);
 reloaded.api.renderCoachPage();
 const dirtyDatesContent=JSON.stringify([reloadOwner.readScheduleState().slots,reloadOwner.readScheduleState().scheduling.templates,reloadOwner.readScheduleState().scheduling.dateOverrides]);
 reloaded.d.getElementById('coachArrangementWeekly').click();
 assert.equal(reloadOwner.readCoachAvailabilityScope('maya').mode,'weekly');
 assert.equal(reloaded.d.getElementById('coachArrangementGuard'),null);
 assert.equal(JSON.stringify([reloadOwner.readScheduleState().slots,reloadOwner.readScheduleState().scheduling.templates,reloadOwner.readScheduleState().scheduling.dateOverrides]),dirtyDatesContent,'Immediate dirty switch has no content rewrite');
 reloaded.d.getElementById('coachArrangementFree').click();
 saveAfterReview(reloaded);
 assert.equal(reloadOwner.readCoachAvailabilityScope('maya','published').mode,'dates',JSON.stringify({draft:reloadOwner.readCoachAvailabilityScope('maya'),message:reloaded.d.getElementById('formMessage').textContent,dirty:reloadOwner.readAvailabilityChanges().dirty,button:reloaded.d.getElementById('saveProfileChanges').disabled,errors:reloaded.errors}));
 restoredDates=await mount({...reloaded.w.localStorage});
 const legacyOwner=restoredDates.api.owner;
 assert.equal(restoredDates.d.getElementById('coachArrangementFree').checked,true);
 assert.equal(restoredDates.d.getElementById('coachPlannerFrom').disabled,true);
 const beforeLegacyBrowse=JSON.stringify(legacyOwner.readScheduleState());
 restoredDates.d.getElementById('nextCalendarWeek').click();
 restoredDates.d.querySelector('[data-method="dropdownPanel"]').click();
 restoredDates.d.querySelector('.availability-day-add').click();
 assert.equal(restoredDates.d.getElementById('coachWorkTimeDialog').open,true);
 restoredDates.d.getElementById('cancelCoachWorkTime').click();
 assert.equal(JSON.stringify(legacyOwner.readScheduleState()),beforeLegacyBrowse,'Free view/add/cancel cannot silently convert the owner');
 restoredDates.d.getElementById('coachArrangementWeekly').click();
 assert.equal(legacyOwner.readCoachAvailabilityScope('maya').mode,'weekly');
 assert.equal(legacyOwner.readCoachAvailabilityScope('maya').end,null,'Explicit entry restores the actual weekly template deadline');
 assert.equal(restoredDates.d.getElementById('coachPlannerLongTerm').checked,true);
 // R-002: the mode switch is not an undo step, so a fresh page has nothing to undo/redo.
 assert.equal(legacyOwner.readAvailabilityHistory().canUndo,false);
 assert.equal(restoredDates.api.undoAvailabilityChange().ok,false);
 assert.equal(legacyOwner.readCoachAvailabilityScope('maya').mode,'weekly');
 assert.equal(restoredDates.d.getElementById('coachArrangementWeekly').checked,true);
 assert.equal(restoredDates.api.redoAvailabilityChange().ok,false);
 assert.equal(legacyOwner.readCoachAvailabilityScope('maya').mode,'weekly');
 saveAfterReview(restoredDates);
 assert.equal(legacyOwner.readCoachAvailabilityScope('maya','published').end,null);
 // A later finite draft can be canceled and projected from the published owner.
 field('coachPlannerLongTerm',false);field('coachPlannerTo','2035-02-01');assert.equal(read().end,'2035-02-01');
 owner.cancelAvailabilityDraft();api.renderCoachPage();assert.equal(read().end,null);assert.equal(node('coachPlannerLongTerm').checked,true);
 const app=api.initializeCoachApp();app.destroy();api.initializeCoachApp();assert.equal(node('coachPlannerLongTerm').checked,true);
 empty=await mount();
 const emptyOwner=empty.api.owner;
 emptyOwner.fixture.installDraftSlots([]);emptyOwner.fixture.installRequests([]);
 emptyOwner.fixture.installDraftPlanning({ ...emptyOwner.readScheduleState().scheduling, templates:[], locks:[], blocks:[], dateOverrides:[], editingScopes:{} });
 empty.api.renderCoachPage();
 const endMode=empty.d.getElementById('coachPlannerLongTerm');endMode.checked=true;endMode.dispatchEvent(new empty.w.Event('change',{bubbles:true}));
 assert.equal(emptyOwner.readCoachAvailabilityScope('maya').end,null);assert.equal(emptyOwner.readScheduleState().scheduling.templates.length,0);
 assert.match(empty.d.getElementById('formMessage').textContent,/尚无可靠每周/,'patternApplied:false cannot claim sellable supply');
 assert.equal(emptyOwner.readAvailabilityChanges().dirty,true);
 const ambiguousPlanning = { ...emptyOwner.readScheduleState().scheduling,
   editingScopes: { maya: { mode:'dates',start:'2035-01-01',end:'2035-01-07' } },
   templates: [
    { id:'era-one',coachId:'maya',effectiveFrom:'2035-01-01',effectiveUntil:'2035-02-01',workWeek:[{weekday:0,start:'09:00',end:'10:00',location:'Zoom'}] },
    { id:'era-two',coachId:'maya',effectiveFrom:'2036-01-01',workWeek:[{weekday:0,start:'10:00',end:'11:00',location:'Zoom'}] },
   ] };
 // This legacy fixture predates any explicit remembered weekly choice.
 delete ambiguousPlanning.weeklyEditingScopes;
 assert.equal(Object.hasOwn(ambiguousPlanning,'weeklyEditingScopes'),false);
 emptyOwner.fixture.installDraftPlanning(ambiguousPlanning);emptyOwner.fixture.clearHistory();empty.api.renderCoachPage();
 // A clean, persisted legacy owner with multiple real weekly eras must not guess.
 assert.equal(emptyOwner.publishAvailabilityDraft().ok,true);
 empty.api.renderCoachPage();
 assert.deepEqual(JSON.parse(JSON.stringify(emptyOwner.readCoachAvailabilityScopeForMode('maya','weekly'))),{scope:null,origin:'ambiguous'},'Legacy fixture has no valid remembered weekly scope');
 const ambiguousContent=()=>{const x=emptyOwner.readScheduleState();return JSON.stringify([x.slots,x.scheduling.templates,x.scheduling.dateOverrides]);};
 const beforeAmbiguousContent=ambiguousContent();
 empty.d.getElementById('coachArrangementWeekly').click();
 assert.equal(emptyOwner.readCoachAvailabilityScope('maya').mode,'weekly');
 assert.equal(ambiguousContent(),beforeAmbiguousContent,'Context fallback never chooses/converts/rewrites either real template era');
 assert.equal(emptyOwner.readAvailabilityHistory().canUndo,false,'R-002: a mode switch is not an undo step');
 assert.equal(empty.d.getElementById('coachArrangementGuard'),null);
 empty.d.getElementById('saveProfileChanges').click();
 assert.equal(ambiguousContent(),beforeAmbiguousContent);
 assert.equal(emptyOwner.readScheduleState().publishedScheduling.templates.length,2);
 assert.deepEqual(p.errors,[]);assert.deepEqual(reloaded.errors,[]);
 console.log('Long-term UI PASS: finite restore, canonical scope command/no-op/undo/redo, legacy dates protected migration/reload, invalid native input retained+guarded, far-week both views read-only, real local Save/reload/cancel, payload metadata and booking protection.');
} finally {p.dom.window.close();reloaded?.dom.window.close();empty?.dom.window.close();restoredDates?.dom.window.close();}
