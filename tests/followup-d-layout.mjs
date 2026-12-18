import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import * as cssTree from 'css-tree';
const css = fs.readFileSync('css/account-sections.css','utf8');
const code = (await build({ stdin: { resolveDir:process.cwd(), contents:`export {initializeAccountSections} from './js/ui/account-sections.js'; export {initializeStudentAccountSections} from './js/student/account-view.generated.js'` }, bundle:true,write:false,format:'iife',globalName:'accountViewTest' })).outputFiles[0].text;
const protectedIds = {
 student:['studentAccountName','studentAccountEmail','studentAccountPhone','studentAccountChannel','studentGuardianName','studentGuardianPhone','studentEmergencyName','studentEmergencyRelationship','studentSafetyNote','studentPasswordOpen','studentParticipantKind','studentSkatingLevel','studentSkatingGoal','studentLongTermNote','studentDefaultDuration','studentDefaultRink','studentDefaultCoach','studentAcceptOtherCoaches','studentNotificationPreferences','studentNotifyBookingReminder','studentNotifyBookingChanges','studentNotifyWaitlist','studentNotifyMarketing'],
 coach:['coachProfileName','openCoachPhotoDialog','coachPhotoPreview','coachBio','coachTeachingDisciplines','coachSpecialtyOptions','coachCustomSpecialties','customSpecialtyEditor','coachRate','lessonOptionsList','lessonOptionEditor','servedRinks','travelsToOtherRinks','travelConditions','profileFeedback','undoProfileChange','previewCoachProfile'],
};
for (const role of ['student','coach']) {
 const dom = new JSDOM(fs.readFileSync(`${role}/index.html`,'utf8'),{runScripts:'outside-only'}),w=dom.window,d=w.document;
 const style=d.createElement('style');style.textContent=css;d.head.append(style);
 const form=d.getElementById(role==='student'?'studentAccountForm':'coachProfileForm');
 try {
  w.eval(code); const controller=role==='student'?w.accountViewTest.initializeStudentAccountSections(form):w.accountViewTest.initializeAccountSections(form);
  assert(form.noValidate, 'Scoped validation must reveal fields before native reportValidity.');
  for(const id of protectedIds[role])assert.equal(form.querySelectorAll(`#${id}`).length,1,`${role} preserves existing ${id}`);
  const ids=[...form.querySelectorAll('[id]')].map(node=>node.id);assert.equal(new Set(ids).size,ids.length);
  assert.equal(form.querySelectorAll('[role="tab"],[role="tablist"],[role="tabpanel"],[data-account-tab]').length,0);
  if(role==='student'){
   assert.equal(d.querySelector('#studentAccountPanel .student-panel-heading'),null);
   assert.equal(form.querySelectorAll('.account-sidebar [data-account-link]').length,3);
   assert.equal(form.querySelectorAll('.account-sections-content > [data-account-section]').length,3);
   for(const id of ['studentAccountName','studentAccountEmail'])assert.equal(d.getElementById(id).tagName,'OUTPUT');
   assert.equal(d.getElementById('studentSafetyNote').getAttribute('aria-describedby'),'studentSafetyPrivacy');assert.match(d.getElementById('studentSafetyPrivacy').textContent,/仅自己可见/);
   assert.equal(d.getElementById('studentNotificationPreferences').hidden,true);assert([...form.querySelectorAll('[data-student-profile^="notifications."]')].every(field=>field.disabled));
  } else {
   assert.equal(form.firstElementChild.className,'account-coach-identity');
   for(const id of ['openCoachPhotoDialog','coachProfileName','previewCoachProfile'])assert(form.firstElementChild.contains(d.getElementById(id)));
   assert.equal(form.querySelectorAll('.account-sidebar').length,0);
   assert(form.querySelector('[data-account-section="skating"] #servedRinks'));assert(form.querySelector('[data-account-section="skating"] #lessonOptionsList'));
   const email=form.querySelector('.account-private-section [data-coach-login-email]');assert(email);assert(!email.matches('input,select,textarea,[contenteditable]'));
  }

  const panels=[...form.querySelectorAll('[data-account-section]')];
  assert.equal(panels.filter(panel=>!panel.hidden).length,role==='student'?1:panels.length);
  for(const panel of panels){assert.equal(w.getComputedStyle(panel.querySelector('.account-section-fields')).display,'none');assert.notEqual(w.getComputedStyle(panel.querySelector('[data-section-summary]')).display,'none');}
  const first=panels[0]; first.querySelector('[data-section-edit]').click();
  assert.notEqual(w.getComputedStyle(first.querySelector('.account-section-fields')).display,'none');assert.equal(w.getComputedStyle(first.querySelector('[data-section-summary]')).display,'none');
  for(const other of panels.slice(1))assert.equal(w.getComputedStyle(other.querySelector('.account-section-fields')).display,'none');
  first.querySelector('[data-section-cancel]').click();assert.equal(w.getComputedStyle(first.querySelector('.account-section-fields')).display,'none');
  controller.destroy();
 } finally{w.close();}
}
const tree=cssTree.parse(css),narrow=[];
cssTree.walk(tree,{visit:'Atrule',enter(rule){if(rule.name==='media'&&cssTree.generate(rule.prelude)==='(max-width:640px)')narrow.push(cssTree.generate(rule));}});
assert(narrow.some(rule=>rule.includes('.account-profile-card{grid-template-columns:minmax(0,1fr)')));
assert(narrow.some(rule=>rule.includes('.profile-field-travel{grid-template-columns:minmax(0,1fr)')));
assert(!/overflow\s*:\s*(?:hidden|clip)/.test(css),'Do not hide unreadable overflow instead of wrapping content.');
console.log('Followup D layout PASS: actual account markup/retained controls, readonly/private/notification contracts, visible identity above default read projections, independent editing and narrow CSS rules. Leaf/jsdom contract only, NOT physical geometry.');
