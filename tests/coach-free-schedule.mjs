import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { date } from './product-domain-support/fixture.mjs';
const plain = value => JSON.parse(JSON.stringify(value));
const weekScope = { mode: 'weekly', start: date, end: null };
let reentered;
const p = await page({ configure(backend) {
  backend.store.transaction(() => {
    const snapshot = backend.store.readWorkspace();
    snapshot.data.scheduling.editingScopes = { coach1: weekScope };
    snapshot.data.scheduling.templates = [{ id:'canonical-week', coachId:'coach1', effectiveFrom:date,
      workWeek:[{weekday:0,start:'14:07',end:'15:13',location:'Zoom',note:'keep weekly'}], unknown:{keep:true} }];
    backend.store.writeWorkspace({ expectedRevision:snapshot.revision, data:snapshot.data });
  });
  backend.command('s1','book',{slotId:'open1',start:'09:00',lessonId:'l30',location:'A'});
} });
try {
  const {w,d,api,backend,commands} = p;
  const node = id => d.getElementById(id);
  const scope = () => plain(api.owner.readCoachAvailabilityScope('coach1'));
  const state = () => JSON.stringify(api.owner.readScheduleState());
  const templates = () => JSON.stringify(api.owner.readScheduleState().scheduling.templates);
  const field = (id,value,event='change') => { const input=node(id); if(input.type==='checkbox') input.checked=Boolean(value); else input.value=value; input.dispatchEvent(new w.Event(event,{bubbles:true})); };
  const booking = plain(backend.store.readWorkspace().data.slots.find(row=>row.booked));
  const originalTemplates = templates();
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const radios = [...d.querySelectorAll('[name="coachArrangementMode"]')];
  assert.deepEqual(radios.map(input=>[input.type,input.value]),[['radio','weekly'],['radio','dates']]);
  assert.equal(node('coachArrangementWeekly').checked,true);
  assert.equal(node('coachPlannerLongTerm').checked,true);
  assert.equal(node('coachPlannerTo').disabled,true);
  assert.equal(commands.length,0,'Mount is query/render only');
  const beforeBrowse=state();node('nextCalendarWeek').click();node('previousCalendarWeek').click();
  assert.equal(state(),beforeBrowse);

  // Requirement4: real label/radio changes are immediate metadata-only edits.
  const initialSlots=JSON.stringify(api.owner.readScheduleState().slots);
  node('coachArrangementFree').closest('label').click();
  assert.equal(scope().mode,'dates');assert.equal(node('coachEditingRangeFields').hidden,true);
  assert.equal(templates(),originalTemplates);assert.equal(api.owner.readAvailabilityChanges().dirty,true);
  node('coachArrangementWeekly').closest('label').click();
  assert.equal(scope().mode,'weekly');assert.equal(node('coachArrangementWeekly').checked,true);
  assert.equal(JSON.stringify(api.owner.readScheduleState().slots),initialSlots);
  assert.equal(templates(),originalTemplates);assert.equal(node('coachArrangementGuard'),null);
  node('coachArrangementFree').click();
  p.reject();await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty,true);
  assert.equal(backend.store.readWorkspace().data.scheduling.editingScopes.coach1.mode,'weekly');
  await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty,false);
  await api.service.refreshCoachService();
  assert.equal(scope().mode,'dates');
  assert.equal(node('coachArrangementFree').checked,true);

  const {calendarUI}=await import('./fixtures/calendar-ui.mjs');const ui=calendarUI(w);
  const cell=(day,minutes)=>node('dragCalendar').querySelector(`.calendar-cell[data-day-index="${day}"][data-minutes="${minutes}"]`);
  node('todayCalendarWeek').click(); // fixture clock is before this known Monday
  field('calendarWeekStart',date);
  node('toggleCalendarHours').click(); // Explicit 24h canvas for drawing outside current supply.
  const publishedBefore=JSON.stringify(api.owner.readScheduleState().publishedScheduling);
  let hit;
  d.elementsFromPoint=()=>hit?[hit]:[];
  const pointer=(node,type)=>node.dispatchEvent(new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:100,clientY:type==='pointerdown'?100:160}));
  ui.selectTool('Zoom');
  hit=cell(1,1020);pointer(hit,'pointerdown');
  hit=cell(1,1035);pointer(ui.calendar,'pointermove');pointer(ui.calendar,'pointerup');
  ui.calendar.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
  hit=null;
  w.confirm=()=>assert.fail('Native confirm must not be used');
  assert.equal(templates(),originalTemplates,'Free draw never rewrites the weekly template');
  assert.equal(JSON.stringify(api.owner.readScheduleState().publishedScheduling),publishedBefore);
  const firstFree=api.owner.readScheduleState().slots.find(row=>row.date==='2035-01-09'&&row.start==='17:00'&&row.location==='Zoom');
  assert(firstFree,'First week is edited at the actual target date');
  assert(firstFree.end >= '17:30','The pointer gesture must construct at least one complete 30-minute lesson before testing publication');
  assert.equal(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-16'&&row.start==='17:00'),false);
  assert.equal(api.owner.readScheduleState().scheduling.dateOverrides.some(row=>row.date==='2035-01-09'&&row.source==='manual'),true);
  ui.key('z',ui.calendar,{ctrlKey:true});assert.equal(api.owner.readScheduleState().slots.some(row=>row.id===firstFree.id),false);
  ui.key('z',ui.calendar,{ctrlKey:true,shiftKey:true});
  assert.equal(api.owner.readScheduleState().slots.some(row=>row.id===firstFree.id),true);
  const saving=api.availability.saveAvailabilityChanges();
  assert.equal(d.querySelector('[data-confirm-dialog]'),null,'Free draw publication must not ask to close open time');
  await saving;
  assert.equal(api.owner.readAvailabilityChanges().dirty,false);
  const freeOwnerBeforeView=scope();const beforeWeekChange=state();
  node('nextCalendarWeek').click();
  assert.deepEqual(scope(),freeOwnerBeforeView);
  assert.equal(state(),beforeWeekChange,'Browsing does not advance an editing range or clear prior free dates');
  d.querySelector('[data-method="dropdownPanel"]').click();
  const add=d.querySelector('#dropdownOpenSlots [data-work-day="2035-01-16"] .availability-day-add');assert(add);add.click();
  field('coachWorkTimeStart','17:07');field('coachWorkTimeEnd','17:39');field('coachWorkTimeLocation','Zoom');field('coachWorkTimeMemo','second week exact');
  node('coachWorkTimeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(node('coachWorkTimeDialog').open,false,node('coachWorkTimeMessage').textContent);
  assert.equal(templates(),originalTemplates);
  assert.equal(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-23'&&row.start==='17:07'),false,'Free addition does not repeat in a later week');
  const second=()=>api.owner.readScheduleState().slots.find(row=>row.date==='2035-01-16'&&row.start==='17:07');assert(second());
  assert(d.querySelector('.calendar-open-block[aria-label*="17:07–17:39"]'),'Both views share the exact draft');
  await api.availability.saveAvailabilityChanges();await api.service.refreshCoachService();
  assert(second());assert(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-09'&&row.start==='17:00'));
  assert.deepEqual(scope(),freeOwnerBeforeView,'Saved free edits do not persist a new viewed-week limit');
  assert.equal(JSON.stringify(backend.store.readWorkspace().data.scheduling.templates),originalTemplates);

  const persisted = plain(backend.store.readWorkspace().data);
  reentered = await page({ configure(b) {
    b.store.transaction(() => { const saved=b.store.readWorkspace(); b.store.writeWorkspace({expectedRevision:saved.revision,data:persisted}); });
  } });
  assert.equal(reentered.d.getElementById('coachArrangementFree').checked,true);
  assert.equal(reentered.d.getElementById('coachEditingRangeFields').hidden,true);
  assert.equal(reentered.commands.length,0,'Fresh role entry restores the saved mode without a business write');
  assert(reentered.api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-09'&&row.start==='17:00'));
  assert(reentered.api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-16'&&row.start==='17:07'));
  assert.equal(JSON.stringify(reentered.api.owner.readScheduleState().scheduling.templates),originalTemplates);

  // Copy/paste is an actual concrete-date replacement, with one undo step and
  // the same confirmation used by Delete. It cannot mutate another week's base.
  d.querySelector('[data-method="calendarPanel"]').click();ui.selectTool();
  const secondBlock=()=>d.querySelector('.calendar-open-block[aria-label^="2035-01-16 17:07"]');
  assert(secondBlock());secondBlock().click();ui.key('c',ui.calendar,{ctrlKey:true});cell(2,1020).click();ui.key('v',ui.calendar,{ctrlKey:true});
  assert(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-17'&&row.start==='17:00'));
  ui.key('z',ui.calendar,{ctrlKey:true});assert.equal(api.owner.readScheduleState().slots.some(row=>row.date==='2035-01-17'&&row.start==='17:00'),false);
  secondBlock().click();ui.key('Delete');
  assert.equal(node('coachCalendarDeleteDialog').open,true);
  assert.equal(d.querySelector('[name="calendarDeleteMode"]'),null);
  assert.match(node('coachCalendarDeleteImpact').textContent,/不影响每周/);
  node('cancelCoachCalendarDelete').click();assert(second());
  ui.key('Delete');ui.confirmDelete('once');assert.equal(second(),undefined);
  ui.key('z',ui.calendar,{ctrlKey:true});assert(second());
  assert.equal(templates(),originalTemplates);
  assert.deepEqual(plain(api.owner.readScheduleState().slots.find(row=>row.id===booking.id)),booking);

  // Switching does not invoke discard confirmation or lose unsaved edits.
  api.owner.addAvailabilityBlocks([{id:'discard-mode',coachId:'coach1',date:'2035-01-16',start:'20:00',end:'20:30',reason:'draft'}]);api.render.renderCoachPage();
  const beforeModeSwitch=JSON.stringify([api.owner.readScheduleState().slots,api.owner.readScheduleState().scheduling.templates,api.owner.readScheduleState().scheduling.dateOverrides]);
  node('coachArrangementWeekly').click();assert.equal(scope().mode,'weekly');assert.equal(scope().end,null);
  assert.equal(api.owner.readScheduleState().blockedExceptions.some(row=>row.id==='discard-mode'),true);
  assert.equal(JSON.stringify([api.owner.readScheduleState().slots,api.owner.readScheduleState().scheduling.templates,api.owner.readScheduleState().scheduling.dateOverrides]),beforeModeSwitch);
  assert.equal(node('coachPlannerLongTerm').checked,true);
  // R-002: the mode switch is not an undo step; undo reverts the earlier block edit and keeps the mode.
  api.owner.undoAvailabilityDraft();api.render.renderCoachPage();assert.equal(scope().mode,'weekly');assert.equal(node('coachArrangementWeekly').checked,true);
  assert.equal(api.owner.readScheduleState().blockedExceptions.some(row=>row.id==='discard-mode'),false);
  api.owner.redoAvailabilityDraft();api.render.renderCoachPage();assert.equal(scope().mode,'weekly');
  assert.equal(api.owner.readScheduleState().blockedExceptions.some(row=>row.id==='discard-mode'),true);
  field('coachPlannerLongTerm',false);
  assert.equal(node('coachPlannerTo').value,'','No fabricated finite deadline after a long-term mount');
  assert.equal(scope().end,null);
  field('coachPlannerTo','2035-01-31');
  assert.equal(scope().end,'2035-01-31');
  await api.availability.saveAvailabilityChanges();await api.service.refreshCoachService();
  assert.equal(node('coachPlannerLongTerm').checked,false);
  assert.equal(node('coachPlannerTo').value,'2035-01-31');
  assert.deepEqual(plain(backend.store.readWorkspace().data.slots.find(row=>row.id===booking.id)),booking);
  assert.deepEqual(reentered.errors,[]);
  assert.deepEqual(p.errors,[]);
  console.log('Free schedule PASS: native radios/owner mode, finite+long preservation, readonly browse, direct dirty switch/save failure/retry/retention, two-week exact draw/card Save/refresh, no template/booking pollution, shared views, copy/paste/delete/undo/redo. Mock transport/backend, no HTTP/native-browser claim.');
} finally {p.dom.window.close();reentered?.dom.window.close();}

const finite = await page({ configure(backend) {
  backend.store.transaction(() => {
    const snapshot=backend.store.readWorkspace();
    snapshot.data.slots=[{id:'finite-original',coachId:'coach1',date,start:'14:00',end:'15:00',location:'Zoom',booked:false,note:'existing weekly'}];
    snapshot.data.scheduling.editingScopes={coach1:{mode:'weekly',start:date,end:'2035-01-31'}};
    snapshot.data.scheduling.templates=[{id:'finite-week',coachId:'coach1',effectiveFrom:date,effectiveUntil:'2035-01-31',workWeek:[{weekday:0,start:'14:00',end:'15:00',location:'Zoom'}]}];
    backend.store.writeWorkspace({expectedRevision:snapshot.revision,data:snapshot.data});
  });
} });
try {
  const {api,w,d,commands}=finite;
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const node=id=>d.getElementById(id);
  const field=(id,value,event='change')=>{const input=node(id);if(input.type==='checkbox')input.checked=value;else input.value=value;input.dispatchEvent(new w.Event(event,{bubbles:true}));};
  const scope=()=>plain(api.owner.readCoachAvailabilityScope('coach1'));
  assert.equal(node('coachPlannerTo').value,'2035-01-31');
  const initial=JSON.stringify(api.owner.readScheduleState());
  field('coachPlannerFrom','invalid','input');
  assert.equal(JSON.stringify(api.owner.readScheduleState()),initial,'Unapplied raw field text is not another business scope');
  node('coachArrangementFree').click();
  await api.availability.saveAvailabilityChanges();
  assert.equal(scope().mode,'dates');
  field('calendarWeekStart',date);
  d.querySelector('[data-method="dropdownPanel"]').click();
  const weeklyBefore=JSON.stringify(api.owner.readScheduleState().scheduling.templates);
  const weeklyCard=[...d.querySelectorAll('.availability-range-card')].find(card=>card.textContent.includes('14:00–15:00')&&card.dataset.rink==='Zoom');
  assert(weeklyCard,'The free editor must also target real template-derived supply');weeklyCard.click();
  field('coachWorkTimeEnd','15:15');
  node('coachWorkTimeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(node('coachWorkTimeDialog').open,false,node('coachWorkTimeMessage').textContent);
  assert.equal(JSON.stringify(api.owner.readScheduleState().scheduling.templates),weeklyBefore,'Free edit of a weekly card is a date exception, never a template rewrite');
  await api.availability.saveAvailabilityChanges();await api.service.refreshCoachService();
  field('calendarWeekStart','2035-01-15');
  const nextMonday=api.model.availabilityWeekDays().find(day=>day.date==='2035-01-15');
  assert(nextMonday.ranges.some(range=>range.location==='Zoom'&&range.start==='14:00'&&range.end==='15:00'),'Another week retains the original weekly interval after a free edit');
  assert.equal(nextMonday.ranges.some(range=>range.location==='Zoom'&&range.end==='15:15'),false);
  node('coachArrangementWeekly').click();
  assert.equal(scope().mode,'weekly');
  assert.equal(scope().end,'2035-01-31','Free metadata cannot truncate the actual finite weekly template');
  assert.equal(node('coachPlannerFrom').value,'invalid','Raw weekly input survives the mode roundtrip');
  const count=commands.length;
  await api.availability.saveAvailabilityChanges();
  assert.equal(commands.length,count,'Invalid restored weekly input blocks publish');
  assert.equal(api.owner.readCoachAvailabilityScope('coach1','published').mode,'dates');
  field('coachPlannerFrom',date);
  await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty,false);
  field('coachPlannerLongTerm',true);
  assert.equal(scope().end,null);
  assert.equal(node('coachPlannerTo').value,'2035-01-31');
  node('coachPlannerToTrigger').click();assert.equal(node('coachPlannerToPopover').hidden,true);
  const longTemplates=JSON.stringify(api.owner.readScheduleState().scheduling.templates);
  node('coachArrangementFree').click();assert.equal(scope().mode,'dates');
  assert.equal(JSON.stringify(api.owner.readScheduleState().scheduling.templates),longTemplates,'Switching cannot discard an explicitly edited long-term lifetime');
  assert.equal(api.owner.readScheduleState().scheduling.templates.find(row=>row.id==='finite-week').effectiveUntil,null);
  await api.availability.saveAvailabilityChanges();
  const app=api.app.initializeCoachApp();app.destroy();api.app.initializeCoachApp();
  assert.equal(node('coachArrangementFree').checked,true);
  const key=new w.KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true});node('coachArrangementWeekly').dispatchEvent(key);
  assert.equal(key.defaultPrevented,false,'Native radio keyboard behavior is not intercepted by calendar shortcuts');
  node('coachArrangementWeekly').click();
  assert.equal(scope().mode,'weekly');assert.equal(scope().end,null);assert.equal(node('coachPlannerLongTerm').checked,true);assert.equal(node('coachPlannerTo').value,'2035-01-31');
  assert.equal(api.owner.undoAvailabilityDraft().ok,false,'A mode switch after saving leaves nothing to undo');api.render.renderCoachPage();
  assert.equal(scope().mode,'weekly');assert.equal(node('coachArrangementWeekly').checked,true);
  assert.deepEqual(finite.errors,[]);
  console.log('Free mode roundtrip PASS: finite/null lifetime, raw invalid input retention, save guard, explicit discard, no fake deadline, native radio key isolation and destroy/reinit.');
} finally {finite.dom.window.close();}


const noTemplateUnknown = { keep: ['original', { value: 73 }] };
const emptyWeek = await page({ configure(backend) {
  backend.store.transaction(() => {
    const snapshot=backend.store.readWorkspace();
    snapshot.data.slots=[];
    snapshot.data.scheduling.templates=[];
    snapshot.data.scheduling.futurePlanning=noTemplateUnknown;
    snapshot.data.scheduling.editingScopes={coach1:{mode:'weekly',start:'2035-02-05',end:null}};
    backend.store.writeWorkspace({expectedRevision:snapshot.revision,data:snapshot.data});
  });
} });
function assertEmptyWeeklySupply(instance) {
  const draft=instance.api.owner.readScheduleState();
  const saved=instance.backend.store.readWorkspace().data;
  assert.deepEqual(plain(draft.slots),[]);
  assert.deepEqual(plain(draft.scheduling.templates),[]);
  assert.deepEqual(plain(draft.publishedSlots),[]);
  assert.deepEqual(plain(draft.publishedScheduling.templates),[]);
  assert.deepEqual(plain(saved.slots),[]);
  assert.deepEqual(plain(saved.scheduling.templates),[]);
  assert.deepEqual(plain(saved.scheduling.futurePlanning),noTemplateUnknown,'Existing unknown planning fields survive mode publication');
}
function assertRememberedWeekly(instance, expected) {
  assert.deepEqual(plain(instance.api.owner.readCoachAvailabilityScopeForMode('coach1','weekly')),
    {scope:expected,origin:'remembered'},'Free mode must expose the precise persisted weekly memory, not none or a guessed template');
  assert.deepEqual(plain(instance.api.owner.readScheduleState().scheduling.weeklyEditingScopes.coach1),expected);
  assert.deepEqual(plain(instance.backend.store.readWorkspace().data.scheduling.weeklyEditingScopes.coach1),expected);
  assertEmptyWeeklySupply(instance);
}
async function verifyFreshWeeklyRestore(persisted, expected) {
  const fresh=await page({configure(backend) {
    backend.store.transaction(() => {
      const snapshot=backend.store.readWorkspace();
      backend.store.writeWorkspace({expectedRevision:snapshot.revision,data:plain(persisted)});
    });
  }});
  try {
    const {api,d,commands}=fresh;
    const node=id=>d.getElementById(id);
    d.querySelector('[data-coach-panel="availabilityPanel"]').click();
    assert.equal(commands.length,0,'A fresh client bootstraps memory without issuing a business command');
    assert.equal(api.owner.readAvailabilityChanges().dirty,false);
    assert.equal(api.owner.readCoachAvailabilityScope('coach1').mode,'dates');
    assert.equal(node('coachArrangementFree').checked,true);
    assert.equal(node('coachEditingRangeFields').hidden,true);
    assertRememberedWeekly(fresh,expected);
    node('coachArrangementWeekly').click();
    assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1')),expected,'Fresh client restores the original weekly scope from the owner');
    assert.equal(node('coachArrangementWeekly').checked,true);
    assert.equal(node('coachEditingRangeFields').hidden,false);
    assert.equal(node('coachPlannerFrom').value,expected.start);
    assert.equal(node('coachPlannerLongTerm').checked,expected.end===null);
    assert.equal(node('coachPlannerTo').value,expected.end??'');
    assert.equal(node('coachPlannerTo').disabled,expected.end===null);
    assert.equal(node('coachPlannerToTrigger').disabled,expected.end===null);
    assertEmptyWeeklySupply(fresh);
    await api.availability.saveAvailabilityChanges();
    assert.equal(api.owner.readAvailabilityChanges().dirty,false);
    assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1','published')),expected);
    assert.deepEqual(plain(fresh.backend.store.readWorkspace().data.scheduling.editingScopes.coach1),expected);
    await api.service.refreshCoachService();
    assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1')),expected);
    assert.equal(node('coachPlannerFrom').value,expected.start);
    assert.equal(node('coachPlannerTo').value,expected.end??'');
    assert.equal(node('coachPlannerLongTerm').checked,expected.end===null);
    assertEmptyWeeklySupply(fresh);
    assert.deepEqual(fresh.errors,[]);
  } finally {fresh.dom.window.close();}
}
try {
  const {api,d,w,backend}=emptyWeek;
  const node=id=>d.getElementById(id);
  const longTerm={mode:'weekly',start:'2035-02-05',end:null};
  const finiteTerm={mode:'weekly',start:'2035-02-05',end:'2035-02-28'};
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  assert.equal(node('coachPlannerFrom').value,longTerm.start);
  assert.equal(node('coachPlannerLongTerm').checked,true);
  node('coachArrangementFree').click();await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty,false);
  assertRememberedWeekly(emptyWeek,longTerm);
  await verifyFreshWeeklyRestore(plain(backend.store.readWorkspace().data),longTerm);
  node('coachArrangementWeekly').click();
  assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1')),longTerm,'Known owner lifetime also survives the same-mount roundtrip');
  assertEmptyWeeklySupply(emptyWeek);
  node('coachPlannerLongTerm').click();
  node('coachPlannerTo').value=finiteTerm.end;node('coachPlannerTo').dispatchEvent(new w.Event('change',{bubbles:true}));
  await api.availability.saveAvailabilityChanges();
  assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1','published')),finiteTerm);
  node('coachArrangementFree').click();await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty,false);
  assertRememberedWeekly(emptyWeek,finiteTerm);
  await verifyFreshWeeklyRestore(plain(backend.store.readWorkspace().data),finiteTerm);
  node('coachArrangementWeekly').click();
  assert.deepEqual(plain(api.owner.readCoachAvailabilityScope('coach1')),finiteTerm);
  assertEmptyWeeklySupply(emptyWeek);
  assert.deepEqual(emptyWeek.errors,[]);
  console.log('No-template memory PASS: exact finite/null weekly scope persists through free Save and fresh-client bootstrap, restores native fields/checkbox, saves/refreshes without supply creation or unknown-field loss.');
} finally {emptyWeek.dom.window.close();}
