import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
const p=await page();
try {
 const {d,w,api}=p;
 const counts=()=>Object.fromEntries(['coachTeachingDisciplines','coachSpecialtyOptions','lessonOptionsList','coachProfileName'].map(id=>[id,d.getElementById(id).children.length||d.getElementById(id).textContent.length]));
 const before=counts(), owner=JSON.stringify(api.owner.readScheduleState());
 assert(Object.values(before).every(n=>n>0));
 const input=d.querySelector('.lesson-name-input');input.value='unfinished native course';input.focus();input.setSelectionRange(3,8);
 const chosen=d.querySelector('#servedRinks input');chosen.checked=!chosen.checked;const checked=chosen.checked,value=chosen.value;
 api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();
 assert.deepEqual(counts(),before,'actual app remount restores all four independently reported UI regions');
 const restored=d.querySelector('.lesson-name-input');assert.equal(restored.value,'unfinished native course');assert.equal(d.activeElement,restored);assert.equal(restored.selectionStart,3);assert.equal(restored.selectionEnd,8);
 assert.equal([...d.querySelectorAll('#servedRinks input')].find(n=>n.value===value).checked,checked,'eventless native rink selection survives');
 assert.equal(JSON.stringify(api.owner.readScheduleState()),owner,'remount is not a business edit or save');
 console.log('rh-profile-remount PASS: actual app dynamic roots/name, raw course/selection/focus and rink checkbox restored without owner mutation.');
}finally{p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
