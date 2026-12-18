import assert from 'node:assert/strict';
import { freshStudentExperience, setup, waitFor } from './fixtures/student-experience.mjs';
const page = await freshStudentExperience({ fixture: setup({ studentProfiles: { s1: { version: 1, participantKind: 'adult', contact: { phone: '4805550100' }, unknown: { keep: true } } } }), outcomes: ['hold', 'hold'] });
try {
 const { $, w, api } = page;
 $('[data-student-panel="studentAccountPanel"]').click();
 const panel=$('[data-account-section="basic"]'),status=$('#studentAccountMessage');
 for (const [index, value] of ['4805550200','4805550300'].entries()) {
  panel.querySelector('[data-section-edit]').click();
  const phone=$('#studentAccountPhone');phone.value=value;phone.dispatchEvent(new w.Event('input',{bubbles:true}));
  panel.querySelector('[data-section-save]').click();await waitFor(()=>page.posts.length===index+1,'Held save');
  assert(api.studentCommands.read().busy);
  page.release();await waitFor(()=>!api.studentCommands.read().busy,'Save ACK');
  assert.equal(status.textContent,'已保存账户资料。','Repeated identical account success must replace intervening command feedback.');
  assert.equal(status.childElementCount,0,'The status keeps its original wrapper-free text layout.');
 }
 assert.equal(page.store.readWorkspace().data.studentProfiles.s1.contact.phone,'4805550300');
 assert.equal(page.store.readWorkspace().data.studentProfiles.s1.unknown.keep,true);
 const controller=api.initializeStudentApp();controller.destroy();api.initializeStudentApp();
 assert.equal(status.textContent,'已保存账户资料。');assert.equal($('#studentAccountPhone').value,'4805550300');assert.equal(page.posts.length,2);
 console.log('Account feedback ownership PASS: repeated identical success after held saves, no wrapper, real memory persistence/unknown, same-DOM remount without extra commands. Mock transport/jsdom.');
} finally {page.close();}
