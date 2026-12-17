import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { waitFor } from './fixtures/student-experience.mjs';
const p=await page();
try{
 const {d,api}=p,form=d.getElementById('coachProfileForm');
 form.querySelector('[data-account-section="basic"] [data-section-edit]').click();
 d.getElementById('coachBio').value='Clean scoped native submission';
 form.querySelector('[data-section-save="basic"]').click();
 await waitFor(()=>p.commands.length===1&&api.owner.readProfileState('coach1').saved.bio==='Clean scoped native submission','Native section submission reaches actual business backend');
 await waitFor(()=>form.querySelector('[data-account-section="basic"]').dataset.editing==='false','Successful unchanged section closes');
 assert.equal(api.owner.readProfileState('coach1').dirty,false);
 assert.equal(api.profile.hasUnsavedCoachProfileChanges(),false,'A receive that recreates identical rink inputs must not manufacture an unsubmitted edit.');
 assert.equal(d.getElementById('profileMessage').textContent,'资料已保存。');
 assert(!Object.hasOwn(p.commands[0].payload.profile,'rate'));assert.equal(p.commands.length,1);
 form.querySelector('[data-account-section="basic"] [data-section-edit]').click();
 const bio=d.getElementById('coachBio'),save=form.querySelector('[data-section-save="basic"]');
 bio.value='Held section submission';const release=p.hold();save.click();
 bio.value='Later native section value';release();
 await waitFor(()=>p.commands.length===2&&!save.disabled&&api.owner.readProfileState('coach1').saved.bio==='Held section submission','Held submission acknowledgement');
 assert.equal(bio.value,'Later native section value');assert(api.profile.hasUnsavedCoachProfileChanges());
 save.click();
 await waitFor(()=>p.commands.length===3&&!save.disabled&&api.owner.readProfileState('coach1').saved.bio==='Later native section value','Explicit later section save');
 assert.equal(api.owner.readProfileState('coach1').dirty,false);assert.equal(api.profile.hasUnsavedCoachProfileChanges(),false,'After explicitly saving the later value, neither old DOM-node receipts nor late callbacks may leave phantom dirty.');
 form.querySelector('[data-account-section="basic"] [data-section-edit]').click();
 bio.value='Submission before photo confirmation';const photoRelease=p.hold();save.click();
 const laterPhoto='data:image/jpeg;base64,bGF0ZXI=';
 // Same named owner replacement used by the separately tested photo-confirm
 // command. Do not fake FileReader/canvas or claim this is native-file evidence.
 api.owner.replaceCoachProfileDraft('coach1',{...api.owner.readProfileState('coach1').effective,photoUrl:laterPhoto});
 photoRelease();await waitFor(()=>p.commands.length===4&&!save.disabled&&api.owner.readProfileState('coach1').saved.bio==='Submission before photo confirmation','Save followed by later photo owner edit');
 assert.equal(api.owner.readProfileState('coach1').effective.photoUrl,laterPhoto);
 assert.notEqual(api.owner.readProfileState('coach1').saved.photoUrl,laterPhoto);
 assert.equal(form.querySelector('[data-account-section="basic"]').dataset.editing,'true','Later confirmed photo must keep this section editable; its old bio receipt cannot hide the remaining Save action.');
 assert(api.profile.hasUnsavedCoachProfileChanges());
 form.querySelector('[data-account-section="basic"] [data-section-cancel]').click();
 form.querySelector('[data-account-section="skating"] [data-section-edit]').click();
 const teachingSave=form.querySelector('[data-section-save="skating"]');d.getElementById('coachRate').value='75';teachingSave.click();
 await waitFor(()=>p.commands.length===5&&!teachingSave.disabled&&api.owner.readProfileState('coach1').saved.rate===75,'Unchanged teaching acknowledgement');
 assert.equal(form.querySelector('[data-account-section="skating"]').dataset.editing,'false');assert.equal(api.owner.readProfileState('coach1').dirty,false,JSON.stringify(api.owner.readProfileState('coach1')));assert.equal(api.profile.hasUnsavedCoachProfileChanges(),false,JSON.stringify({state:api.owner.readProfileState('coach1'),fields:[...form.querySelectorAll('input,textarea,select')].map(field=>[field.id,field.value,field.checked])}));
}finally{p.api.app.initializeCoachApp().destroy();p.w.close();}
console.log('Followup D clean receipt PASS: real DOM submit/entry, service partial ACK, refreshed identical input nodes do not create phantom dirty or extra commands. Mock transport/business memory.');
