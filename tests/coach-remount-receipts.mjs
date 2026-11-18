import assert from 'node:assert/strict';
import { page, tick } from './coach-editor-support/page.mjs';
const p=await page();
const {api,d,w,commands,backend}=p;
try {
  const bio=d.getElementById('coachBio');
  bio.value='first';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
  const release=p.hold(), first=api.profile.saveCoachProfile({preventDefault(){}});
  const old=api.app.initializeCoachApp();old.destroy();const current=api.app.initializeCoachApp();
  bio.value='later raw';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
  bio.focus();bio.setSelectionRange(2,6);
  release();const receipt=await first;
  assert.equal(receipt.ok,true);assert.equal(backend.store.readWorkspace().data.coachProfiles.coach1.bio,'first');
  assert.equal(bio.value,'later raw');assert.equal(d.activeElement,bio);assert.equal(bio.selectionEnd,6);
  const before=commands.length;
  const next=await api.profile.saveCoachProfile({preventDefault(){}});
  assert.equal(next?.ok,true,'a completed first receipt releases pending across remount; second save needs no redundant retry');
  assert.equal(commands.length,before+1,'second save issues exactly its own command');
  assert.equal(backend.store.readWorkspace().data.coachProfiles.coach1.bio,'later raw');
  assert.equal(d.getElementById('coachServiceRetry').hidden,true);
  current.destroy();assert.deepEqual(p.errors,[]);
  console.log('Coach remount receipts PASS: first confirmed before/after remount, later input/focus retained, second save proceeds without retry. Mock transport/transaction-memory, not TCP/browser/SQLite.');
} finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
// Finish while completely unmounted, then project on reattach without fetching
// or issuing a replacement mutation. Record booking undo independently of DOM.
for (const remountBeforeReceipt of [false,true]) for (const type of ['cancel-booking','modify-booking']) {
  let bookingId;
  const p=await page({configure(b) {bookingId=b.command('s1','book',{slotId:'open1',lessonId:'l30',start:'10:00',location:'A'}).result.bookingId;}});
  const {api,d,commands,backend}=p;
  try {
    const original=JSON.stringify(backend.store.readWorkspace().data.slots.find(row=>row.id===bookingId));
    const release=p.hold();let success=0,failure=0,busy=[];
    const result=api.bookings.runCoachBookingCommand(type,{bookingId,...(type==='modify-booking'?{attendeeName:'Later attendee',note:'new note'}:{})},{
      success(){success++;throw Error('retired success called');},failure(){failure++;},busy(v){busy.push(v);},
    });
    assert.equal(commands.length,1);
    api.app.initializeCoachApp().destroy();
    assert.equal(api.service.inspectTestJournal().every(item=>!item.hasView),true,'journal drops every retired DOM/view closure');
    assert.deepEqual(busy,[true,false]);
    if (remountBeforeReceipt) api.app.initializeCoachApp();
    const sentinel=d.getElementById('coachServiceMessage');sentinel.textContent='detached sentinel';
    release();const receipt=await result;assert.equal(receipt.ok,true);assert.equal(receipt.applied,true);
    assert.equal(sentinel.textContent,'detached sentinel');assert.equal(success,0);assert.equal(failure,0);assert.deepEqual(busy,[true,false]);
    assert.equal(api.service.inspectTestJournal().length,0,'confirmed terminal item removed without a mounted view');
    api.app.initializeCoachApp();assert.equal(d.getElementById('coachRemoteUndo').hidden,false,'actor undo receipt fact survives detached settlement');
    await api.bookings.undoRemoteCoachBooking();assert.equal(commands.length,2);
    assert.equal(commands[1].type,'undo-booking');
    const restored=backend.store.readWorkspace().data.slots.find(row=>row.id===bookingId);
    assert.equal(JSON.stringify(restored),original,'undo restores full booking including price/unknown/identity');
    assert.equal(d.getElementById('coachRemoteUndo').hidden,true);
  } finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
{
  let bookingId;
  const p=await page({configure(b){bookingId=b.command('s1','book',{slotId:'open1',lessonId:'l30',start:'10:00',location:'A'}).result.bookingId;}});
  const {api,d,commands}=p;
  try {
    const release=p.hold();p.lose();
    const old=api.bookings.runCoachBookingCommand('cancel-booking',{bookingId});
    api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();release();
    const unknown=await old;assert.equal(unknown.committed,'unknown');
    assert.equal(d.getElementById('coachRemoteUndo').hidden,true,'unconfirmed commit cannot fabricate an undo token');
    const frozen=JSON.stringify(commands[0]);
    const blocked=await api.bookings.runCoachBookingCommand('cancel-booking',{bookingId});
    assert.equal(blocked.code,'pending');assert.equal(commands.length,1,'unknown blocks a new command');
    d.getElementById('coachServiceRetry').click();await tick();await tick();
    assert.equal(commands.length,2);assert.equal(JSON.stringify(commands[1]),frozen,'explicit retry keeps exact id/payload/revision');
    assert.equal(d.getElementById('coachRemoteUndo').hidden,false,'replayed confirmation records original undo facts');
    assert.equal(d.getElementById('coachServiceRetry').hidden,true);
    await api.bookings.undoRemoteCoachBooking();assert.equal(commands.length,3);
  } finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
{
  const p=await page();const {api,d}=p;
  try {
    let release, oldSuccess=0, oldFailure=0;
    const promise=api.service.runCoachServiceOperation('probe',()=>new Promise(resolve=>{release=resolve;}),{success(){oldSuccess++;},failure(){oldFailure++;}});
    api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();
    d.getElementById('coachServiceMessage').textContent='new view';
    p.actor('c2');const identity=await api.service.refreshCoachService();
    assert.equal(identity.reload,true);
    const identityMessage=d.getElementById('coachServiceMessage').textContent;
    release({ok:true,applied:true,committed:true});await promise;
    assert.equal(oldSuccess,0);assert.equal(oldFailure,0);assert.equal(d.getElementById('coachServiceMessage').textContent,identityMessage);
    assert.equal(d.getElementById('coachRemoteUndo').hidden,true,'old actor result cannot install undo into a changed scope');
  } finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
console.log('Coach remount receipt lifecycle PASS: cancel/modify late confirmations retain actor undo, detached no view callbacks, retired closure release, unknown strict same-key replay and undo, identity isolation. Mock units only.');

{
  const p=await page();const {api,d}=p;
  try {
    let resolve, records=0, lateView=0;
    const result=api.service.runCoachServiceOperation('partial',()=>new Promise(done=>{resolve=done;}),{
      recordReceipt(){records++;},success(){lateView++;},failure(){lateView++;},
    });
    api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();
    resolve({ok:true,committed:true,applied:false,operation:{command:{id:'frozen-partial'}}});await result;
    assert.equal(records,1,'a confirmed receipt records its business facts even if local projection could not apply');
    assert.equal(lateView,0);
    let replacements=0;
    const pending=await api.service.runCoachServiceOperation('partial',()=>{replacements++;return {ok:true};});
    assert.equal(pending.code,'pending');assert.equal(replacements,0,'confirmed commit awaiting sync never silently gets a new key');
    assert.equal(d.getElementById('coachServiceRetry').hidden,false);
  } finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
{
  const p=await page();const {api,d,w,commands}=p;
  try {
    const bio=d.getElementById('coachBio');bio.value='rejected first';bio.dispatchEvent(new w.Event('input',{bubbles:true}));
    const release=p.hold();p.reject();const old=api.profile.saveCoachProfile({preventDefault(){}});
    api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();
    bio.value='later retained';bio.dispatchEvent(new w.Event('input',{bubbles:true}));bio.focus();bio.setSelectionRange(1,4);
    release();const rejected=await old;assert.equal(rejected.status,409);assert.equal(rejected.committed,false);
    assert.equal(bio.value,'later retained');assert.equal(d.activeElement,bio);assert.equal(bio.selectionEnd,4);
    const next=await api.profile.saveCoachProfile({preventDefault(){}});assert.equal(next.ok,true);assert.equal(commands.length,2);
    assert.notEqual(commands[0].id,commands[1].id,'explicit next submit after definitive rejection uses its own command');
  } finally {api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
