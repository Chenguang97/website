import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { date, open } from './product-domain-support/fixture.mjs';
const plain = value => JSON.parse(JSON.stringify(value));
let first, second;
const p = await page({ configure(b) {
  first = b.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:60}}).result.requestId;
  second = b.command('s2','create-request',{coachId:'coach1',proposal:{date,start:'14:00',end:'14:30',location:'A',lessonId:'l30',price:60}}).result.requestId;
} });
const { d, w, api, backend } = p;
const node = id => d.getElementById(id);
try {
  api.requests.openCoachRequestWorkspace(first);
  api.requests.openCoachRequestProposal();
  const reply = node('coachRequestReply'), location = node('coachRequestLocation');
  reply.value = '正在组合 raw reply'; reply.focus(); reply.setSelectionRange(2,5);
  reply.dispatchEvent(new w.CompositionEvent('compositionstart',{bubbles:true,data:'正在'}));
  location.value = 'raw autofill without event';
  node('coachRequestStart').value = ''; node('coachRequestPrice').value = '';
  node('coachRequestMessage').textContent = 'keep current feedback';
  const formValues = () => [...node('coachRequestForm').querySelectorAll('input,textarea,select')].map(n => [n,n.value]);
  const beforeFields = formValues();
  const hold = p.holdRefresh(), refreshing = api.service.refreshCoachService();
  reply.value += ' 后来输入'; reply.setSelectionRange(3,7);
  hold(); await refreshing;
  for (const [field,value] of beforeFields) assert.equal(field.value,field === reply ? value+' 后来输入' : value);
  assert.equal(d.activeElement, reply); assert.equal(reply.selectionStart,3); assert.equal(reply.selectionEnd,7);
  assert.equal(node('coachRequestProposalFields').hidden,false);
  assert.equal(node('openCoachRequestProposal').hidden,true);
  assert.equal(node('coachRequestMessage').textContent,'keep current feedback');
  reply.dispatchEvent(new w.CompositionEvent('compositionend',{bubbles:true,data:'输入'}));
  // Ordinary paint cannot choose a fallback or reset raw input, or write/fetch.
  const facts = JSON.stringify(api.owner.readScheduleState()), storage = JSON.stringify({...w.localStorage});
  const commands = p.commands.length, selected = node('coachRequestId').value;
  for (let i=0;i<4;i++) api.requestRender.renderCoachBookingRequests();
  assert.equal(JSON.stringify(api.owner.readScheduleState()),facts);
  assert.equal(JSON.stringify({...w.localStorage}),storage); assert.equal(p.commands.length,commands);
  assert.equal(node('coachRequestId').value,selected); assert.equal(location.value,'raw autofill without event');
  api.requests.cancelCoachRequestProposal();
  assert.equal(reply.value,''); assert.equal(location.value,'A'); assert.equal(node('coachRequestPrice').value,'60');
  assert.equal(node('coachRequestProposalFields').hidden,true);
  api.editor.chooseCoachBookingRequest(second); assert.equal(node('coachRequestId').value,second);
  assert.equal(node('coachRequestStart').value,'14:00');
  reply.value='second raw';
  api.editor.chooseCoachBookingRequest(first); assert.equal(reply.value,'');
  api.requests.openCoachRequestProposal(); reply.value='terminal sentinel';
  backend.command('s1','end-request',{requestId:first}); await api.service.refreshCoachService();
  assert.equal(node('coachRequestId').value,first,'an ended request stays selected and moves into history');
  assert.equal(node('coachRequestHistory').open,true,'history opens so the selected ended request stays visible');
  api.requests.openCoachRequestWorkspace(first);
  assert.equal(reply.disabled,true); assert.equal(node('coachRequestProposalFields').hidden,true);
  assert.equal(node('openCoachRequestProposal').hidden,true);
  // Planner owns native inputs. Background facts update route membership only;
  // existing matched directions retain the actual raw node, not a read/restore copy.
  for (const [id, value] of [['coachPlannerFrom', date], ['coachPlannerTo', date]]) { const input = d.getElementById(id); input.value = value; input.dispatchEvent(new w.Event('change', { bubbles: true })); }
  const base = [...plain(api.owner.readScheduleState().slots),open('routeA','09:00','10:00','A','coach1','2035-01-01')];
  api.owner.fixture.installDraftSlots([...base,open('routeB','10:00','11:00','B','coach1','2035-01-01')]);
  api.planner.openSchedulingSettings();
  const gap=d.querySelector('[data-config="sameRinkGap"]'), prep=d.querySelector('[data-config="onlinePreparationMinutes"]');
  const travel=d.querySelector('[data-from="A"][data-to="B"] input'); assert(travel);
  gap.value=''; prep.value=''; travel.value='37';
  d.querySelector('[data-lunch="mode"][value="none"]').checked=true;
  const details=d.querySelector('[data-travel-details]'); details.open=true;
  travel.focus();
  const form=node('coachSchedulerConfig'), config=JSON.stringify(api.owner.getSchedulingConfig());
  api.owner.fixture.installDraftSlots([...base,open('routeB','10:00','11:00','B','coach1','2035-01-01'),open('routeC','11:00','12:00','C','coach1','2035-01-01')]);
  api.refresh.receiveCoachBookingChanges();
  assert.equal(d.querySelector('[data-from="A"][data-to="B"] input'),travel);
  assert.equal(d.activeElement,travel); assert.equal(travel.value,'37');
  assert.equal(gap.value,''); assert.equal(prep.value,''); assert.equal(details.open,true);
  assert.equal(d.querySelector('[data-lunch="mode"]:checked').value,'none');
  assert(d.querySelector('[data-from="A"][data-to="C"] input'));
  for (let i=0;i<3;i++) api.plannerRender.renderWorkTimetable();
  assert.equal(d.querySelector('[data-config="sameRinkGap"]'),gap); assert.equal(form.isConnected,true);
  assert.equal(JSON.stringify(api.owner.getSchedulingConfig()),config,'paint never applies raw settings');
  api.owner.fixture.installDraftSlots([...base,open('routeB','10:00','11:00','B','coach1','2035-01-01')]);
  api.refresh.receiveCoachBookingChanges(); assert.equal(d.querySelector('[data-from="A"][data-to="C"]'),null);
  assert.equal(d.activeElement,travel); assert.equal(travel.value,'37');
  // Explicit open retains established reset behavior, unlike a receive/paint.
  api.planner.openSchedulingSettings(); assert.notEqual(d.querySelector('[data-config="sameRinkGap"]'),gap);
  assert.equal(d.querySelector('[data-config="sameRinkGap"]').value,'0');
  // Unrelated feature editing surfaces are not rebuilt by service refresh.
  const bio=node('coachBio'); bio.value='native profile without event';bio.focus();bio.setSelectionRange(2,6);
  await api.service.refreshCoachService(); assert.equal(bio.value,'native profile without event');assert.equal(d.activeElement,bio);assert.equal(bio.selectionEnd,6);
  const current=api.app.initializeCoachApp(); current.destroy(); const remount=api.app.initializeCoachApp();
  assert.equal(node('coachBio'),bio); remount.destroy(); assert.deepEqual(p.errors,[]);
  console.log('Coach service editors PASS: actual modules/mock transport+transaction memory; same/new/terminal selection, explicit cancel, raw no-event IME/autofill/focus, keyed travel membership, read-only repeat paint, unrelated profile, remount. NO browser/TCP/SQLite claim.');
} finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
