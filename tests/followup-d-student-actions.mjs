import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as cssTree from 'css-tree';
import assert from 'node:assert/strict';
import { freshStudentExperience, setup, waitFor, now } from './fixtures/student-experience.mjs';

const profile = { version: 1, participantKind: 'adult', contact: { name: 'Legacy display', phone: '4805550100', preferredChannel: 'sms' }, guardian: { name: 'Saved guardian', phone: '555' }, notifications: { bookingReminder: true }, unknown: { keep: [1] } };
const open = p => {
  p.$('[data-student-panel="studentAccountPanel"]').click();
  const form=p.$('#studentAccountForm');
  const panels=key=>form.querySelector(`[data-account-section="${key}"]`);
  const edit=key=>{if(panels(key).dataset.editing!=='true')panels(key).querySelector('[data-section-edit]').click();};
  const save=key=>panels(key).querySelector('[data-section-save]');
  const disabled=()=>[...form.querySelectorAll('[data-section-save]')].map(button=>button.disabled);
  const state=value=>assert.deepEqual(disabled(),[value,value,value],`All account saves must reflect one command state: ${JSON.stringify(p.api.studentCommands.read())}`);
  const click=key=>{assert.equal(save(key).disabled,false,`${key} must be genuinely enabled before a normal click`);save(key).click();};
  return {form,panels,edit,save,disabled,state,click};
};
// D-DATA-002: the response is held AFTER the real memory transaction commits,
// exactly like the independent HTTP case. Keep the strong later30 assertion.
for (const events of [false, true]) {
 const seeded={...profile,ageCategory:'adults',preferences:{durationMinutes:30,acceptOtherCoaches:false}};
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:seeded}})});
 try {
  const c=open(p);c.state(false);for(const section of ['basic','skating','preferences'])c.edit(section);
  const duration=p.$('#studentDefaultDuration'),phone=p.$('#studentAccountPhone'),age=p.$('#studentParticipantKind');
  const native=(field,value)=>{field.value=value;if(events){field.dispatchEvent(new p.w.CompositionEvent('compositionstart',{bubbles:true}));field.dispatchEvent(new p.w.Event('input',{bubbles:true}));field.dispatchEvent(new p.w.Event('change',{bubbles:true}));field.dispatchEvent(new p.w.CompositionEvent('compositionend',{bubbles:true}));}};
  native(duration,'60');native(phone,'4805550234');native(age,'kids-teens');
  const original=p.w.fetch;let release,held=false;const gate=new Promise(resolve=>release=resolve);
  p.w.fetch=async(...args)=>{const response=await original(...args);if(new URL(args[0]).pathname==='/api/commands'&&!held){held=true;await gate;}return response;};
  c.click('preferences');await waitFor(()=>held,'Committed200 response hold');assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,60);
  native(duration,'30');native(phone,'4805550100');native(age,'adults');release();
  await waitFor(()=>!p.api.studentCommands.read().busy,'Delayed preferences ACK');c.state(false);
  assert.equal(duration.value,'30','Later pending60 -> original saved30 must survive the earlier ACK, with or without input events.');
  assert.equal(phone.value,'4805550100');assert.equal(age.value,'adults');assert.equal(c.panels('preferences').dataset.editing,'true');assert.equal(c.form.dataset.dirty,'true');
  assert.equal(p.posts.length,1);assert.deepEqual(JSON.parse(JSON.stringify(p.posts[0].command.payload.patch)),{preferences:{durationMinutes:60}});
  assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,60,'Later30 is a draft until explicit second Save.');
  p.w.fetch=original;c.click('preferences');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'Explicit later30 Save');
  assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,30);assert.equal(c.form.dataset.dirty,'false');assert.deepEqual(JSON.parse(JSON.stringify(p.posts[1].command.payload.patch)),{preferences:{durationMinutes:30}});
  const saved=p.store.readWorkspace().data.studentProfiles.s1;assert.equal(saved.contact.name,seeded.contact.name);assert.deepEqual(saved.unknown,seeded.unknown);assert.equal(saved.participantKind,'adult');
 } finally {p.close();}
}
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}}),outcomes:['hold']});
 try{
  const c=open(p);console.log('cold-start',JSON.stringify({blocked:p.api.studentCommands.read().blocked,disabled:c.disabled(),posts:p.posts.length}));c.state(false);
  const slots=JSON.stringify(p.store.readWorkspace().data.slots),users=JSON.stringify(p.store.listUsers());
  c.edit('basic');c.edit('skating');p.$('#studentParticipantKind').value='kids-teens';c.click('skating');
  assert.equal(p.posts.length,1);assert(p.api.studentCommands.read().busy);c.state(true);
  c.save('basic').click();c.save('preferences').click();assert.equal(p.posts.length,1,'Disabled real buttons cannot create another command.');
  p.$('#studentParticipantKind').value='';p.$('#studentAccountPhone').value='4805550111';p.release();
  await waitFor(()=>!p.api.studentCommands.read().busy,'Held ACK');c.state(false);
  assert.equal(p.$('#studentParticipantKind').value,'');assert.equal(p.$('#studentAccountPhone').value,'4805550111');
  assert.equal(p.store.readWorkspace().data.studentProfiles.s1.ageCategory,'kids-teens');
  c.click('basic');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'Basic real click ACK');c.state(false);
  c.edit('preferences');p.$('#studentDefaultDuration').value='45';c.click('preferences');await waitFor(()=>p.posts.length===3&&!p.api.studentCommands.read().busy,'Preferences real click ACK');c.state(false);
  const patches=JSON.parse(JSON.stringify(p.posts.map(row=>row.command.payload.patch)));
  assert.deepEqual(patches,[{ageCategory:'kids-teens'},{contact:{phone:'4805550111'}},{preferences:{durationMinutes:45}}]);
  assert.equal(p.$('#studentParticipantKind').value,'','Other section draft remains unsubmitted.');
  const saved=p.store.readWorkspace().data.studentProfiles.s1;assert.equal(saved.participantKind,'adult');assert.equal(saved.contact.name,'Legacy display');assert.equal(saved.contact.preferredChannel,'sms');assert.deepEqual(saved.notifications,{bookingReminder:true});assert.deepEqual(saved.unknown,{keep:[1]});
  // Refresh has no account submit callback: changed must still disable the group.
  const original=p.w.fetch;let releaseRefresh,started=false;const gate=new Promise(resolve=>releaseRefresh=resolve);
  p.w.fetch=async(...args)=>{if(new URL(args[0]).pathname==='/api/bootstrap'){started=true;await gate;}return original(...args);};
  const refreshing=p.api.studentCommands.refresh();assert(p.api.studentCommands.read().busy);c.state(true);await waitFor(()=>started,'Refresh transport gate');c.save('skating').click();assert.equal(p.posts.length,3);releaseRefresh();await refreshing;c.state(false);p.w.fetch=original;
  // Destroy/remount while another actual command is held: no stale view can
  // re-enable or duplicate submission; the one command owner completes it.
  let releaseCommand;const commandGate=new Promise(resolve=>releaseCommand=resolve);p.w.fetch=async(...args)=>{if(new URL(args[0]).pathname==='/api/commands')await commandGate;return original(...args);};
  c.edit('basic');p.$('#studentAccountPhone').value='4805550122';c.click('basic');c.state(true);p.api.initializeStudentApp().destroy();p.api.initializeStudentApp();c.state(true);releaseCommand();await waitFor(()=>p.posts.length===4&&!p.api.studentCommands.read().busy,'Remounted ACK');c.state(false);p.w.fetch=original;
  assert.equal(p.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550122');assert.equal(p.posts.length,4);
  assert.equal(JSON.stringify(p.store.readWorkspace().data.slots),slots);assert.equal(JSON.stringify(p.store.listUsers()),users);
 }finally{p.close();}
}
// The independently reported minor-guard path must be reachable by a normal
// enabled Skating Save, while preserving the existing saved guardian policy.
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:{version:1,participantKind:'minor',unknown:{keep:true}}}})});
 try{
  const c=open(p);c.state(false);c.edit('skating');p.$('#studentParticipantKind').value='adults';c.click('skating');
  assert.equal(p.posts.length,0);assert.equal(p.doc.activeElement,p.$('#studentGuardianName'));assert.equal(c.panels('basic').dataset.editing,'true');assert(p.$('#studentAccountMessage').textContent.includes('监护人'));c.state(false);
  assert(p.$('#studentGuardianName').required);assert(p.$('#studentGuardianPhone').required);
  p.$('#studentGuardianName').value='Real guardian';p.$('#studentGuardianPhone').value='4805550177';c.click('basic');await waitFor(()=>p.posts.length===1&&!p.api.studentCommands.read().busy,'Guardian section real click');c.state(false);
  c.click('skating');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'Age section after saved guardian');c.state(false);
  const saved=p.store.readWorkspace().data.studentProfiles.s1;assert.equal(saved.participantKind,'minor');assert.equal(saved.ageCategory,'adults');assert.deepEqual(saved.guardian,{name:'Real guardian',phone:'4805550177'});assert.deepEqual(saved.unknown,{keep:true});
  assert.deepEqual(JSON.parse(JSON.stringify(p.posts[0].command.payload.patch)),{guardian:{name:'Real guardian',phone:'4805550177'}});assert.deepEqual(JSON.parse(JSON.stringify(p.posts[1].command.payload.patch)),{ageCategory:'adults'});
 }finally{p.close();}
}
// A committed server receipt is not UI-ready until the existing owner has
// accepted its projection. Reuse the fixture's explicit owner-refusal port.
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}})});
 try{
  const c=open(p);c.state(false);c.edit('basic');p.$('#studentAccountPhone').value='4805550188';p.w.rejectOwnerApplication=true;c.click('basic');
  await waitFor(()=>p.posts.length===1&&!p.api.studentCommands.read().busy,'Committed but unapplied receipt');
  assert.equal(p.api.studentCommands.read().last.committed,true);assert.equal(p.api.studentCommands.read().last.applied,false);c.state(true);assert.equal(p.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550188');
  p.$('#studentAccountPhone').value='4805550199';p.w.rejectOwnerApplication=false;await p.api.studentCommands.refresh();c.state(false);assert.equal(p.api.studentCommands.read().last,null);assert.equal(p.$('#studentAccountPhone').value,'4805550199');assert.equal(p.posts.length,1,'Readonly confirmation refresh must not resend a committed command.');
 }finally{p.close();}
}
// Same-field boolean/select/text returns to the original saved value are
// later edits too, including input/change notifications and eventless autofill.
for(const events of [false,true])for(const [selector,section,oldValue,sentValue,path] of [
 ['#studentAcceptOtherCoaches','preferences','false','true','acceptOtherCoaches'],
 ['#studentParticipantKind','skating','adults','kids-teens','ageCategory'],
 ['#studentAccountPhone','basic','4805550100','4805550222','phone'],
]){
 const seeded={...profile,ageCategory:'adults',preferences:{durationMinutes:30,acceptOtherCoaches:false}};
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:seeded}})});
 try{
  const c=open(p);c.edit(section);const field=p.$(selector);field.value=sentValue;
  const original=p.w.fetch;let release,held=false;const gate=new Promise(resolve=>release=resolve);p.w.fetch=async(...args)=>{const response=await original(...args);if(new URL(args[0]).pathname==='/api/commands'&&!held){held=true;await gate;}return response;};
  c.click(section);await waitFor(()=>held,'Typed committed response hold');field.value=oldValue;if(events){field.dispatchEvent(new p.w.Event('input',{bubbles:true}));field.dispatchEvent(new p.w.Event('change',{bubbles:true}));}
  release();await waitFor(()=>!p.api.studentCommands.read().busy,'Typed late original-value ACK');
  assert.equal(field.value,oldValue);assert.equal(c.form.dataset.dirty,'true');assert.equal(c.panels(section).dataset.editing,'true');
  const saved=p.store.readWorkspace().data.studentProfiles.s1;assert.equal(path==='phone'?saved.contact.phone:path==='ageCategory'?saved.ageCategory:saved.preferences.acceptOtherCoaches,path==='acceptOtherCoaches'?true:sentValue);
  p.w.fetch=original;c.click(section);await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'Explicit typed original-value Save');assert.equal(field.value,oldValue);assert.equal(c.form.dataset.dirty,'false');
 }finally{p.close();}
}
// Unknown receipt metadata survives GET refresh and original-key confirmation,
// even when later30 equals the pre-submit base. No second transaction on retry.
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:{...profile,preferences:{durationMinutes:30}}}}),outcomes:['lost']});
 try{
  const c=open(p);c.edit('preferences');const duration=p.$('#studentDefaultDuration');duration.value='60';c.click('preferences');await waitFor(()=>!p.api.studentCommands.read().busy,'Unknown60 result');assert.equal(p.api.studentCommands.read().last.committed,'unknown');const committed=p.store.readWorkspace();duration.value='30';
  await p.api.studentCommands.refresh();c.state(true);assert.equal(duration.value,'30');await p.api.studentCommands.retry();c.state(false);
  assert.equal(duration.value,'30');assert.equal(c.form.dataset.dirty,'true');assert.equal(p.posts.length,2);assert.equal(p.posts[0].command.id,p.posts[1].command.id);assert.equal(p.posts[0].key,p.posts[1].key);assert.deepEqual(p.store.readWorkspace(),committed);
  c.click('preferences');await waitFor(()=>p.posts.length===3&&!p.api.studentCommands.read().busy,'Explicit30 after original-key confirmation');assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,30);
 }finally{p.close();}
}
for(const settleUnmounted of [false,true]){
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:{...profile,preferences:{durationMinutes:30}}}})});
 try{
  const c=open(p);c.edit('preferences');const duration=p.$('#studentDefaultDuration');duration.value='60';const original=p.w.fetch;let release,held=false;const gate=new Promise(resolve=>release=resolve);p.w.fetch=async(...args)=>{const response=await original(...args);if(new URL(args[0]).pathname==='/api/commands'&&!held){held=true;await gate;}return response;};
  c.click('preferences');await waitFor(()=>held,'Remount committed60 hold');duration.value='30';p.api.initializeStudentApp().destroy();if(!settleUnmounted)p.api.initializeStudentApp();release();await waitFor(()=>!p.api.studentCommands.read().busy,'Remount confirmed60');if(settleUnmounted)p.api.initializeStudentApp();
  c.state(false);assert.equal(duration.value,'30');assert.equal(c.form.dataset.dirty,'true');assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,60);p.w.fetch=original;
  c.click('preferences');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'Remounted explicit later30');assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,30);
 }finally{p.close();}
}
// Explicit Cancel resets its own local intent; it cannot revoke a committed
// server command. Fresh typing after Cancel remains a separate later edit.
for(const typeAgain of [false,true]){
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:{...profile,preferences:{durationMinutes:30}}}})});
 try{
  const c=open(p);c.edit('preferences');const duration=p.$('#studentDefaultDuration');duration.value='60';const original=p.w.fetch;let release,held=false;const gate=new Promise(resolve=>release=resolve);p.w.fetch=async(...args)=>{const response=await original(...args);if(new URL(args[0]).pathname==='/api/commands'&&!held){held=true;await gate;}return response;};
  c.click('preferences');await waitFor(()=>held,'Cancel committed60 hold');c.panels('preferences').querySelector('[data-section-cancel]').click();assert.equal(duration.value,'30');if(typeAgain){c.edit('preferences');duration.value='45';}release();await waitFor(()=>!p.api.studentCommands.read().busy,'Post-cancel receipt');
  assert.equal(duration.value,typeAgain?'45':'60');assert.equal(c.form.dataset.dirty,String(typeAgain));assert.equal(p.posts.length,1);assert.equal(p.store.readWorkspace().data.studentProfiles.s1.preferences.durationMinutes,60);
 }finally{p.close();}
}
// A definite validation rejection changed nothing, so the student may correct and
// resubmit at once; an actual stale revision still requires the explicit refresh.
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}})});
 try{
  const c=open(p);c.state(false);c.edit('basic');const note=p.$('#studentSafetyNote');note.value='x'.repeat(2001);
  const before=p.store.readWorkspace();c.click('basic');await waitFor(()=>p.posts.length===1&&!p.api.studentCommands.read().busy,'validation rejection');
  assert.equal(p.api.studentCommands.read().last.status,422);assert.equal(p.api.studentCommands.read().last.committed,false);assert.equal(p.api.studentCommands.read().last.rejected,true);
  assert.equal(p.api.studentCommands.read().blocked,false);c.state(false);assert.deepEqual(p.store.readWorkspace(),before);assert.equal(note.value,'x'.repeat(2001));
  note.value='ok';c.click('basic');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'validation corrected save');c.state(false);
  assert.equal(p.store.readWorkspace().data.studentProfiles.s1.safetyNote,'ok');assert.notEqual(p.posts[0].command.id,p.posts[1].command.id);
 }finally{p.close();}
}
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}})});
 try{
  const c=open(p);c.state(false);c.edit('basic');const phone=p.$('#studentAccountPhone');phone.value='4805550133';
  p.store.transaction(()=>{const snapshot=p.store.readWorkspace();snapshot.data.studentProfiles.s1.version++;snapshot.data.studentProfiles.s1.unknown.newSaved='keep';p.store.writeWorkspace({expectedRevision:snapshot.revision,data:snapshot.data});});
  const before=p.store.readWorkspace();c.click('basic');await waitFor(()=>p.posts.length===1&&!p.api.studentCommands.read().busy,'stale rejection');
  assert.equal(p.api.studentCommands.read().last.status,409);assert.equal(p.api.studentCommands.read().last.committed,false);c.state(true);
  assert.deepEqual(p.store.readWorkspace(),before);c.save('skating').click();assert.equal(p.posts.length,1);assert.equal(phone.value,'4805550133');
  await p.api.studentCommands.refresh();c.state(false);assert.equal(phone.value,'4805550133');
  phone.value='4805550144';c.click('basic');await waitFor(()=>p.posts.length===2&&!p.api.studentCommands.read().busy,'stale explicit corrected save');c.state(false);assert.equal(p.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550144');assert.notEqual(p.posts[0].command.id,p.posts[1].command.id);
 }finally{p.close();}
}
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}}),outcomes:['lost']});
 try{
  const c=open(p);c.state(false);c.edit('basic');const phone=p.$('#studentAccountPhone');phone.value='4805550155';c.click('basic');await waitFor(()=>p.posts.length===1&&!p.api.studentCommands.read().busy,'Lost response');assert.equal(p.api.studentCommands.read().last.committed,'unknown');c.state(true);
  const committed=p.store.readWorkspace();phone.value='4805550166';c.save('preferences').click();assert.equal(p.posts.length,1);await p.api.studentCommands.refresh();c.state(true);assert.equal(p.api.studentCommands.read().last.committed,'unknown');assert.equal(phone.value,'4805550166');
  const retry=p.api.studentCommands.retry();c.state(true);await retry;c.state(false);assert.equal(p.posts.length,2);assert.equal(p.posts[0].command.id,p.posts[1].command.id);assert.equal(typeof p.posts[0].key,'string');assert.equal(p.posts[0].key,p.posts[1].key);assert.deepEqual(p.store.readWorkspace(),committed,'Same-key confirmation must not perform a second business transaction.');assert.equal(phone.value,'4805550166');
  c.click('basic');await waitFor(()=>p.posts.length===3&&!p.api.studentCommands.read().busy,'Later explicit save after confirmation');c.state(false);assert.equal(p.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550166');
 }finally{p.close();}
}
{
 const p=await freshStudentExperience({fixture:setup({studentProfiles:{s1:profile}})});
 try{
  const c=open(p);c.state(false);c.edit('basic');p.$('#studentAccountPhone').value='Unsubmitted old actor';const original=p.w.fetch,user=p.store.findUserById('s2');
  const response=body=>({ok:true,status:200,headers:{get:name=>name==='content-type'?'application/json':null},text:async()=>JSON.stringify(body)});
  p.w.fetch=(url,options)=>new URL(url).pathname==='/api/auth/session'?Promise.resolve(response({service:true,user,csrfToken:'new-session'})):new URL(url).pathname==='/api/bootstrap'?Promise.resolve(response(p.fixture.service.bootstrap(user,now))):original(url,options);
  await p.api.studentCommands.refresh();assert.equal(p.api.studentCommands.read().identityCurrent,false);c.state(true);for(const button of c.form.querySelectorAll('[data-section-save]'))button.click();assert.equal(p.posts.length,0,'A changed actor cannot submit an old private form.');assert(c.form.closest('.student-tab-panel').inert);assert.equal(p.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550100');
 }finally{p.close();}
}
console.log('Student account command actions PASS: actual cold role entry and real three-section button clicks; held ACK/refresh/remount group sync, definite/stale guards, unknown same-key recovery, actor invalidation and preserved drafts/identity/guardian/unknown/bookings. Mock transport + actual memory business; no Chrome/HTTP claim.');

// Feedback owns normal content layout now; no retired global savebar rules.
{
 const source=fs.readFileSync('css/student-product.css','utf8'),account=fs.readFileSync('css/account-sections.css','utf8');
 assert(!/^[ \t]*\.student-account-save(?: \.primary-button)?\s*\{/m.test(source));
 const css=cssTree.parse(source+'\n'+account);
 function applicable(tree,width){let text='';tree.children.forEach(node=>{if(node.type==='Rule')text+=cssTree.generate(node);else if(node.type==='Atrule'&&node.block){const query=node.prelude?cssTree.generate(node.prelude):'';const min=/min-width:(\d+)px/.exec(query),max=/max-width:(\d+)px/.exec(query);if(node.name!=='media'||(!min||width>=Number(min[1]))&&(!max||width<=Number(max[1])))text+=applicable(node.block,width);}});return text;}
 for(const width of [1440,390]){
  const dom=new JSDOM(fs.readFileSync('student/index.html','utf8'));const d=dom.window.document,style=d.createElement('style');style.textContent=applicable(css,width);d.head.append(style);const box=d.querySelector('.account-profile-card .student-account-save'),message=d.getElementById('studentAccountMessage');
  assert.equal(box.children.length,1);assert.equal(box.firstElementChild,message);message.textContent='已保存提交内容；其他修改尚未保存。';let computed=dom.window.getComputedStyle(box);assert.equal(computed.display,'block');assert.equal(computed.width,'auto');assert.equal(computed.textAlign,'left');assert.equal(dom.window.getComputedStyle(message).fontSize,'13px');
  message.textContent='';computed=dom.window.getComputedStyle(box);assert.equal(computed.display,'none');dom.window.close();
 }
 console.log('Account feedback layout PASS:1440/390 applicable CSS, no104px/fixed/sticky legacy rule, content-width left alignment, retained13px status and empty hiding. Not a physical browser geometry claim.');
}
