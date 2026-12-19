import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, users, now, date } from './product-domain-support/fixture.mjs';
import { answerConfirmDialog } from './fixtures/confirm-dialog.mjs';

// Actual role entry, client, owner and backend business commands; transport and
// transactional memory store are test adapters, not HTTP/SQLite/browser proof.
const code = buildSync({ stdin: { contents: `
export { ready } from './js/coach-entry.js';
export async function api() { return {
  app: await import('./js/coach/app.js'),
  owner: await import('./js/core/state.js'),
  profile: await import('./js/coach/profile/save-controller.js'),
  photo: await import('./js/coach/profile/photo-controller.js'),
  requests: await import('./js/coach/bookings/request-actions.js'),
  details: await import('./js/coach/bookings/details-actions.js'),
  service: await import('./js/coach/service-controller.js'),
  bookings: await import('./js/coach/bookings/service-commands.js'),
  availability: await import('./js/coach/availability/actions.js'),
  navigation: await import('./js/coach/navigation.js'),
  render: await import('./js/coach/render.js'),
  model: await import('./js/coach/availability/work-time-model.js'),
  planner: await import('./js/coach/availability/planner-actions.js'),
  localBookings: await import('./js/coach/bookings/actions.js'),
  scope: await import('./js/coach/availability/planner-state.js'),
}; }
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'coachTest' }).outputFiles[0].text;
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const plain = value => JSON.parse(JSON.stringify(value));
async function page({ pending = false, configure } = {}) {
  const backend = setup();
  configure?.(backend);
  if (pending) backend.store.transaction(() => backend.store.updateUser('c1', { status: 'pending' }));
  const commands = [], errors = [];
  let delay = null, refreshDelay = null, lost = false, reject = false, sessions = 0;
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''), {
    url: 'https://coach.test/coach/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      const RealDate = w.Date;
      w.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return new RealDate(now).getTime(); } };
      w.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
      w.ResizeObserver = class { observe(){} disconnect(){} };
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLDialogElement.prototype.showModal = function(){this.open=true;};
      w.HTMLDialogElement.prototype.close = function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
      w.confirm = () => assert.fail('Native confirm must not be used');
      w.fetch = async (url, options) => {
        const path = new URL(url).pathname;
        const actor = backend.store.findUserById('c1');
        if (path === '/api/auth/session') { sessions++; return json({service:true,user:actor,csrfToken:'csrf'}); }
        if (path === '/api/bootstrap') {
          const snapshot=backend.service.bootstrap(actor, now);
          if (refreshDelay) { const wait=refreshDelay;refreshDelay=null;await wait; }
          return json(snapshot);
        }
        if (path === '/api/commands') {
          const command = JSON.parse(options.body); commands.push(command);
          if (delay) { const wait = delay; delay=null; await wait; }
          if (reject) { reject=false; return json({ok:false,code:'revision-conflict',message:'conflict'},409); }
          try {
            const result = backend.service.execute(actor, command, now);
            if (lost) { lost=false; throw Object.assign(Error('lost after commit'),{lost:true}); }
            return json(result);
          } catch(error) { if(error.lost)throw error; return json({ok:false,code:error.code,message:error.message},error.status||500); }
        }
        throw Error(path);
      };
    },
  });
  dom.window.eval(code);
  await dom.window.coachTest.ready;
  const api = await dom.window.coachTest.api();
  return { dom, w:dom.window, d:dom.window.document, api, backend, commands, errors,
    holdRefresh() { let resolve; refreshDelay=new Promise(done=>{resolve=done;}); return resolve; },
    hold() { let resolve; delay=new Promise(done=>{resolve=done;}); return resolve; }, lose(){lost=true;}, reject(){reject=true;} };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
{
  const p=await page();
  try {
    // Match real loaded CSS, including the design system's author display rules.
    const style=p.d.createElement('style');style.textContent=['css/design-system.css','css/coach-service.css'].map(file=>fs.readFileSync(file,'utf8')).join('\n');p.d.head.append(style);
    for (const id of ['coachServiceRetry','coachRemoteUndo','coachServiceReload']) assert.equal(p.w.getComputedStyle(p.d.getElementById(id)).display,'none',id+' initial hidden');
    const finish=p.holdRefresh(),old=p.api.service.refreshCoachService();
    p.api.app.initializeCoachApp().destroy();
    let callbacks=0;
    // New app subscribes its own DOM projection, not the retired refresh Promise.
    const next=p.api.app.initializeCoachApp();
    p.backend.store.transaction(()=>{
      const value=p.backend.store.readWorkspace();value.data.coachProfiles.coach1.name='New server name';
      p.backend.store.writeWorkspace({expectedRevision:value.revision,data:value.data});
    });
    const current=p.api.service.refreshCoachService();
    assert.notStrictEqual(current,old);
    await current;
    assert.equal(p.d.getElementById('coachHeading').textContent.includes('New server name'),true,'new mount synchronizes its actual DOM while old refresh is pending');
    const heading=p.d.getElementById('coachHeading').textContent;
    finish();await old;
    assert.equal(p.d.getElementById('coachHeading').textContent,heading,'retired refresh cannot regress new DOM');
    next.destroy();assert.deepEqual(p.errors,[]);
    console.log('Coach refresh/hidden PASS: exact author CSS hidden controls; new mount starts and projects its own refresh while retired refresh remains pending, old response cannot regress DOM.');
  } finally {p.dom.window.close();}
}
{
  const p = await page(); const {w,d,api,commands,backend}=p;
  try {
    assert.equal(d.querySelector('#servedRinks').textContent.includes('Arcadia'),false,'service has actual directory');
    assert.equal(d.querySelectorAll('#servedRinks input').length,2);
    const bio=d.getElementById('coachBio');
    bio.value='submitted';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
    const release=p.hold();
    const save=api.profile.saveCoachProfile({preventDefault(){}});
    assert.equal(commands.length,1,'freeze/capture before returning to input event loop');
    d.querySelector('[data-lesson-id="l45"] [data-action="remove-lesson"]').click();
    bio.value='immediate later edit';bio.dispatchEvent(new w.Event('input',{bubbles:true}));bio.focus();
    release(); await save;
    assert.equal(backend.store.readWorkspace().data.coachProfiles.coach1.bio,'submitted');
    assert.equal(api.owner.readProfileState('coach1').effective.bio,'immediate later edit');
    assert.equal(api.owner.readProfileState('coach1').dirty,true);
    assert.equal(api.owner.readProfileState('coach1').effective.lessonOptions.length,1,'later catalog deletion retained');
    assert.equal(bio.value,'immediate later edit');assert.equal(d.activeElement,bio);
    assert.equal(api.owner.undoCoachProfileDraft('coach1').ok,true,'real course-delete history retained');
    assert.equal(api.owner.readProfileState('coach1').effective.lessonOptions.length,2);
    bio.value='response lost';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
    p.lose(); await api.profile.saveCoachProfile({preventDefault(){}});
    const count=commands.length, command=plain(commands.at(-1));
    await api.profile.saveCoachProfile({preventDefault(){}});
    assert.equal(commands.length,count,'unknown commit blocks replacement id');
    d.getElementById('coachServiceRetry').click();await tick();await tick();
    assert.deepEqual(commands.at(-1),command,'same id/payload/revision retry');
    assert.equal(api.owner.readProfileState('coach1').saved.bio,'response lost');
    assert.equal(api.owner.readProfileState('coach1').dirty,false);
    for (const [id, value] of [['coachPlannerFrom', date], ['coachPlannerTo', date]]) { const input = d.getElementById(id); input.value = value; input.dispatchEvent(new w.Event('change', { bubbles: true })); }
    assert.equal(api.availability.changeWorkTimeRange({date},null,{start:'17:00',end:'18:00',location:'A'},{mode:'weekly',start:date,end:date}), '');
    assert.equal(api.owner.readAvailabilityChanges().dirty,true);
    const releasePublish=p.hold();
    const publish=api.availability.saveAvailabilityChanges();
    assert.equal(commands.at(-1).type,'publish-availability');
    assert.equal(commands.at(-1).payload.openSlots.some(row=>'booked' in row||'coachId' in row),false);
    api.owner.addAvailabilityBlocks([{id:'later-block',coachId:'coach1',date,start:'19:00',end:'20:00',reason:'later'}]);
    releasePublish();await publish;
    assert.equal(api.owner.readAvailabilityChanges().dirty,true,'publish ack retains later draft');
    assert.equal(api.owner.readScheduleState().blockedExceptions.some(row=>row.id==='later-block'),true);
    assert.equal(backend.store.readWorkspace().data.blockedExceptions.some(row=>row.id==='later-block'),false);
    assert.equal(api.owner.undoAvailabilityDraft().ok,true,'post-submit block edit remains undoable');
    assert.equal(api.owner.readScheduleState().blockedExceptions.some(row=>row.id==='later-block'),false);
    assert.equal(api.owner.readAvailabilityChanges().dirty,false,'undo returns to the newly confirmed publication');
    assert.deepEqual(plain(api.owner.readScheduleState().slots).sort((a,b)=>a.id.localeCompare(b.id)),plain(api.owner.readScheduleState().publishedSlots).sort((a,b)=>a.id.localeCompare(b.id)),'undo never replaces confirmed supply/bookings with the pre-publish snapshot');
    api.owner.addAvailabilityBlocks([{id:'later-block',coachId:'coach1',date,start:'19:00',end:'20:00',reason:'later',note:'independent note'}]);
    p.reject(); await api.availability.saveAvailabilityChanges();
    assert.equal(api.owner.readAvailabilityChanges().dirty,true,'409 does not acknowledge draft');
    assert.equal(backend.store.readWorkspace().data.blockedExceptions.some(row=>row.id==='later-block'),false);
    // Existing block dialog must remain a draft action, including the original 12 weeks.
    api.localBookings.openBlockTimeDialog();
    d.getElementById('blockDialogDate').value=date;
    d.getElementById('blockDialogStart').value='20:00';d.getElementById('blockDialogEnd').value='20:30';
    d.getElementById('blockRepeatWeekly').checked=true;
    const commandCount=commands.length;
    api.localBookings.addBlockException({preventDefault(){}});
    assert.equal(commands.length,commandCount,'block dialog does not publish');
    assert.equal(api.owner.readScheduleState().blockedExceptions.length,13,'one later draft plus twelve repeated blocks');
    const currentDraft=JSON.stringify(api.owner.readScheduleState().slots);
    d.querySelector('[data-config="onlinePreparationMinutes"]').value='0';
    await api.planner.generateScheduleDraft();
    assert.equal(JSON.stringify(api.owner.readScheduleState().slots),currentDraft,'Generate refreshes facts but does not publish or replace edited supply');
    assert.equal(commands.length,commandCount);
    const blockReceipt = await api.availability.saveAvailabilityChanges();
    if (api.owner.readAvailabilityChanges().dirty) console.error(JSON.stringify({blockReceipt,changes:api.owner.readAvailabilityChanges(),draftBlocks:api.owner.readScheduleState().blockedExceptions,publishedBlocks:api.owner.readScheduleState().publishedBlockedExceptions,draftPlanning:api.owner.readScheduleState().scheduling,publishedPlanning:api.owner.readScheduleState().publishedScheduling}));
    assert.equal(api.owner.readAvailabilityChanges().dirty,false,'successful block publication acknowledges submitted blocks');
    assert.equal(backend.store.readWorkspace().data.blockedExceptions.length,13,'all one-plus-twelve blocks persisted');
    const persistedBlocks = backend.store.readWorkspace().data.blockedExceptions;
    assert.equal(persistedBlocks.find(row=>row.id==='later-block').reason,'later');
    assert.equal(persistedBlocks.find(row=>row.id==='later-block').note,'independent note');
    assert.deepEqual(plain(backend.store.readWorkspace().data.slots.find(row=>row.id==='open1').unknown),{keep:true},'existing supply unknown metadata survives publication');
    assert.equal(persistedBlocks.filter(row=>row.id!=='later-block').every(row=>row.reason==='不可预约时间'),true,'all twelve draft reasons are stored');
    assert.equal(blockReceipt.ok,true);assert.equal(blockReceipt.applied,true);
    const before=JSON.stringify(backend.store.inspect());api.render.renderCoachPage();
    assert.equal(JSON.stringify(backend.store.inspect()),before,'ordinary render zero backend writes');
    const app=api.app.initializeCoachApp();
    bio.value='late completion';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
    const finish=p.hold(); const oldSave=api.profile.saveCoachProfile({preventDefault(){}});
    app.destroy();
    d.getElementById('coachServiceMessage').textContent='new owner sentinel';
    finish();await oldSave;
    assert.equal(d.getElementById('coachServiceMessage').textContent,'new owner sentinel','old response cannot update detached UI owner');
    const next=api.app.initializeCoachApp();assert.notEqual(next,app);app.destroy();assert.equal(api.app.initializeCoachApp(),next);
    assert.deepEqual(p.errors,[]);
  } finally {p.dom.window.close();}
}
{
  const p=await page({pending:true});
  try {
    const style=p.d.createElement('style');style.textContent=fs.readFileSync('css/design-system.css','utf8')+fs.readFileSync('css/coach-service.css','utf8');p.d.head.append(style);
    assert.equal(p.w.getComputedStyle(p.d.getElementById('coachPendingTrigger')).display,'none');
    assert.equal(p.d.querySelector('[data-coach-panel="bookingsPanel"]').disabled,true);
    p.api.navigation.activateCoachPanel('availabilityPanel');
    assert.equal(p.d.documentElement.dataset.activeCoachPanel,'profilePanel');
    const result=await p.api.bookings.runCoachBookingCommand('cancel-booking',{bookingId:'x'});
    assert.equal(result.ok,false);assert.equal(p.commands.length,0);
  } finally {p.dom.window.close();}
}

{
  let bookingId, requestId;
  const p = await page({ configure(backend) {
    bookingId = backend.command('s1','book',{slotId:'open1',lessonId:'l30',start:'10:00',location:'A'}).result.bookingId;
    requestId = backend.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'12:00',end:'12:30',location:'A',lessonId:'l30',price:60}}).result.requestId;
  } });
  const {api,d,w,backend,commands}=p;
  try {
    const booked = plain(backend.store.readWorkspace().data.slots.find(row=>row.id===bookingId));
    const cancelling = api.details.prepareCoachBookingCancellation(bookingId);
    assert.match(answerConfirmDialog(d), /确定要取消/); await cancelling;
    // prepare delegates to the async handler; await the actual transport settlement.
    await tick(); await tick();
    assert.equal(commands.at(-1).type,'cancel-booking');
    assert.equal(backend.store.readWorkspace().data.slots.find(row=>row.id===bookingId).status,'Cancelled');
    assert.equal(d.getElementById('coachRemoteUndo').hidden,false);
    await api.bookings.undoRemoteCoachBooking();
    const restored=backend.store.readWorkspace().data.slots.find(row=>row.id===bookingId);
    assert.equal(restored.start,booked.start);assert.equal(restored.lessonPrice,booked.lessonPrice);
    assert.equal(restored.student.email,booked.student.email);
    api.requests.openCoachRequestWorkspace(requestId);
    d.getElementById('coachRequestReply').value='message1';
    const release=p.hold();const reply=api.requests.sendCoachRequestReply();
    d.getElementById('coachRequestReply').value='later unsent message';
    release();await reply;
    assert.equal(d.getElementById('coachRequestReply').value,'later unsent message');
    assert.equal(backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).events.some(row=>row.message==='message1'),true);
    await api.requests.extendCurrentCoachRequest();
    assert.equal(commands.at(-1).type,'extend-request');
    d.getElementById('coachRequestDate').value=date;
    d.getElementById('coachRequestStart').value='13:07';
    d.getElementById('coachRequestEnd').value='13:37';
    d.getElementById('coachRequestLocation').value='A';
    d.getElementById('coachRequestPrice').value='65.25';
    await api.requests.counterCurrentCoachRequest();
    assert.equal(commands.at(-1).type,'propose-request');
    assert.equal(backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).proposal.price,65.25);
    // Coach cannot accept their own proposed version. A student offers a new one.
    backend.command('s1','propose-request',{requestId,proposal:{date,start:'14:00',end:'14:30',location:'A',price:67.25}});
    await api.service.refreshCoachService();
    api.requests.openCoachRequestWorkspace(requestId);
    const version=backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).proposal.version;
    await api.requests.acceptCurrentCoachRequest();
    assert.equal(commands.at(-1).payload.proposalVersion,version);
    assert.equal(backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===requestId).status,'agreed');
    const agreed=backend.store.readWorkspace().data.slots.find(row=>row.specialRequestId===requestId);
    assert.equal(agreed.lessonPrice,67.25,'accepted negotiated price remains authoritative');
    const second=backend.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'15:00',end:'15:30',location:'A',lessonId:'l30',price:60}}).result.requestId;
    await api.service.refreshCoachService();api.requests.openCoachRequestWorkspace(second);
    const endConfirmed=async()=>{const ending=api.requests.endCurrentCoachRequest();answerConfirmDialog(d);await ending;};
    p.reject();await endConfirmed();
    assert.equal(backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===second).status,'negotiating');
    assert.equal(d.getElementById('coachRequestMessage').textContent,'conflict');
    await endConfirmed();
    assert.equal(backend.store.readWorkspace().data.bookingRequests.find(row=>row.id===second).status,'ended');
    assert.deepEqual(p.errors,[]);
  } finally {p.dom.window.close();}
}

{
  const p=await page({pending:true,configure(backend) {
    backend.store.transaction(() => {
      const value=backend.store.readWorkspace();delete value.data.coachProfiles.coach1;
      backend.store.writeWorkspace({expectedRevision:value.revision,data:value.data});
    });
  }});
  try {
    assert.equal(p.d.getElementById('coachRate').value,'');
    assert.equal(p.d.querySelectorAll('.lesson-option-row').length,0,'new real empty profile invents no paid lesson');
    assert.equal(p.d.getElementById('coachHeading').textContent.includes('Maya'),false);
    p.backend.store.transaction(()=>p.backend.store.updateUser('c1',{status:'active'}));
    const result=await p.api.service.refreshCoachService();
    assert.equal(result.code,'identity-changed');
    assert.equal(p.d.getElementById('coachServiceReload').hidden,false);
    assert.equal(p.api.service.coachCanManage(),false,'newly approved scope requires reload, no old-owner privilege escalation');
  } finally {p.dom.window.close();}
}
{
  const p=await page({configure(backend) {
    backend.store.transaction(()=>{
      const value=backend.store.readWorkspace();
      value.data.rinks[0].name='<img src=x onerror=alert(1)>';
      value.data.coachProfiles.coach1.servedRinks=[value.data.rinks[0].name,'B'];
      value.data.coachProfiles.coach1.lessonOptions[0].id='bad" data-injected="yes';
      backend.store.writeWorkspace({expectedRevision:value.revision,data:value.data});
    });
  }});
  try {
    assert.equal(p.d.querySelector('#servedRinks img'),null);
    assert.equal(p.d.querySelector('#scheduleLegend img'),null);
    assert.equal(p.d.querySelector('[data-injected]'),null);
    let calls=0;
    await p.api.service.runCoachServiceOperation('ack-probe',async()=>{calls++;return {ok:true,committed:true,applied:false};});
    await p.api.service.runCoachServiceOperation('ack-probe',async()=>{calls++;return {ok:true};});
    assert.equal(calls,1,'confirmed commit with failed local ack never creates replacement command');
    assert.deepEqual(p.errors,[]);
  } finally {p.dom.window.close();}
}

{
  const p=await page();const {w,d,api}=p;const readers=[];
  try {
    w.FileReader=class extends w.EventTarget {
      readAsDataURL(){this.readyState=1;readers.push(this);}
      abort(){this.readyState=2;}
    };
    w.Image=class extends w.EventTarget {
      width=900;height=600;
      set src(value){this.dispatchEvent(new w.Event('load'));}
    };
    w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
    w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,chosen';
    const file=d.getElementById('coachPhotoFile');
    Object.defineProperty(file,'files',{configurable:true,value:[{type:'image/png'}]});
    const bio=d.getElementById('coachBio');bio.value='profile before photo';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
    const release=p.hold(),save=api.profile.saveCoachProfile({preventDefault(){}});
    api.photo.openCoachPhotoDialog({currentTarget:d.getElementById('openCoachPhotoDialog')});
    const cancelled=api.photo.handleCoachPhotoFileChange();api.photo.closeCoachPhotoDialog();
    readers[0].result='data:image/png;base64,late';readers[0].dispatchEvent(new w.Event('load'));await cancelled;
    assert.equal(api.owner.readProfileState('coach1').effective.photoUrl||'','', 'ordinary cancel/late decoding does not submit a photo');
    api.photo.openCoachPhotoDialog({currentTarget:d.getElementById('openCoachPhotoDialog')});
    const selected=api.photo.handleCoachPhotoFileChange();
    readers[1].result='data:image/png;base64,next';readers[1].dispatchEvent(new w.Event('load'));await selected;
    api.photo.confirmCoachPhoto();release();await save;
    assert.equal(api.owner.readProfileState('coach1').saved.photoUrl||'','');
    assert.equal(api.owner.readProfileState('coach1').effective.photoUrl,'data:image/jpeg;base64,chosen');
    assert.equal(api.owner.readProfileState('coach1').dirty,true,'photo selected during save remains an unsaved later edit');
    assert.deepEqual(p.errors,[]);
  } finally {p.dom.window.close();}
}
console.log('Product coach service PASS: actual role/client/owner/backend dispatch, dynamic directory, awaited profile+later edits/history/focus, unknown commit same-key retry, availability draft+later blocks, render purity, rebuild and pending guard. Mock transport/store; no browser/TCP/SQLite claim.');
