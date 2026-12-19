import assert from 'node:assert/strict';
import { page, tick } from './account-support/page.mjs';
import { answerConfirmDialog, answerConfirmDialogAndSettle } from './fixtures/confirm-dialog.mjs';
{
 const p=await page('account');
 try {
  const account=p.api.account,field=p.d.getElementById('studentAccountPhone'),before=p.backend.store.readWorkspace(),cache=p.api.client.readBootstrap();
  assert.equal(typeof account.receive,'function');assert.equal(account.hasUnsavedChanges(),false);
  const initial=field.value;field.value='Autofill without event';field.focus();field.setSelectionRange(2,7);
  const n=p.requests.length,html=p.d.getElementById('studentAccountForm').dataset.dirty;
  for(let i=0;i<4;i++)assert.equal(account.hasUnsavedChanges(),true);
  assert.equal(p.requests.length,n);assert.strictEqual(p.api.client.readBootstrap(),cache);assert.deepEqual(p.backend.store.readWorkspace(),before);assert.equal(p.d.getElementById('studentAccountForm').dataset.dirty,html);assert.equal(p.d.activeElement,field);assert.equal(field.selectionEnd,7);
  field.value=initial;assert.equal(account.hasUnsavedChanges(),false);
  const check=p.d.querySelector('input[type="checkbox"][data-student-profile]');const checked=check.checked;assert(check.disabled);check.checked=!checked;assert.equal(account.hasUnsavedChanges(),false,'Unavailable notification preferences cannot become unsaved edits.');check.checked=checked;assert.equal(account.hasUnsavedChanges(),false);
  assert.deepEqual(p.errors,[]);
 }finally{p.api.scope.destroy();p.api.client.destroy();p.w.close();}
}
for(const action of ['logout','switch']) {
 const p=await page();
 try {
  const field=p.d.getElementById('studentAccountPhone'),original=field.value;
  assert.equal(typeof p.api.port.projected,'function');assert.equal(p.api.port.beforeLogout(),true);
  // Real service port detects actual unsent record messages, including no-event
  // raw text, without inventing a workflow owner. No real app delegation claim.
  const reply=p.d.querySelector('form[data-student-request-message] textarea');assert(reply);reply.value='Unsent native message';const guard=p.api.port.beforeLogout();assert.match(answerConfirmDialog(p.d,'cancel'),/未发送的消息/);assert.equal(await guard,false);reply.value='';
  field.value='Later native profile';field.focus();field.setSelectionRange(1,5);
  const saved=JSON.stringify(p.api.owner.readConfirmedServiceProjection()),cache=p.api.client.readBootstrap();
  const trigger=p.d.querySelector('[data-account-trigger]');trigger.click();
  const button=p.d.querySelector(action==='logout'?'[data-auth-logout]':'[data-auth-switch]');button.click();await answerConfirmDialogAndSettle(p.d,'cancel');assert.equal(p.requests.filter(r=>r.url.endsWith('/logout')).length,0);assert.equal(field.value,'Later native profile');assert.equal(field.selectionEnd,5);
  button.click();await answerConfirmDialogAndSettle(p.d);await tick();assert.equal(p.requests.filter(r=>r.url.endsWith('/logout')).length,1);assert.equal(p.cookie().id,'s1');assert.strictEqual(p.api.client.readBootstrap(),cache);assert.equal(JSON.stringify(p.api.owner.readConfirmedServiceProjection()),saved);assert.equal(field.value,'Later native profile');assert.equal(field.selectionEnd,5);assert.equal(p.navigation.length,0);
  p.succeed();button.click();await answerConfirmDialogAndSettle(p.d);await tick();assert.equal(p.confirmations(),0,'native confirm is never used');assert.equal(p.cookie(),null);assert.equal(p.api.client.readBootstrap(),null);assert.equal(p.d.getElementById('studentAccountName'),null);assert.equal(p.navigation.at(-1),'/website/student/login/index.html?coach=coach1');
  assert.deepEqual(p.errors,[]);
 }finally{p.api.scope.destroy();p.api.client.destroy();p.w.close();}
}
console.log('Student account exit port PASS: native autofill/base dirty reads are pure and unavailable notification checkboxes do not create edits; projected/receive retained; unsent record message guard; both logout/switch cancel before network, failure retains owner/cache/raw/selection, success tears down view and fresh same-entry navigation. Actual service/account/startup ports+business-memory/mock transport; studentApp delegation intentionally left to UI worker/parent.');
