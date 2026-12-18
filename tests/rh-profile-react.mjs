import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export * from './js/coach/profile/render.js'; export { fixture, readProfileState, readScheduleState } from './js/core/state.js'; export {showLessonRowError,disposeLessonErrors} from './js/coach/profile/lesson-controller.js';`},bundle:true,write:false,format:'iife',globalName:'profileReact'})).outputFiles[0].text;
const dom=new JSDOM(fs.readFileSync('coach/index.html','utf8'),{url:'https://profile.test/coach/',runScripts:'outside-only',pretendToBeVisual:true});
try {
 const w=dom.window,d=w.document;w.eval(code);const api=w.profileReact;
 const profile=JSON.parse(JSON.stringify(api.readProfileState('maya').effective));
 profile.customSpecialties=['<img src=x> long specialty'];profile.selectedCustomSpecialties=profile.customSpecialties;
 api.fixture.installProfiles({maya:profile});
 const before=JSON.stringify(api.readScheduleState());api.renderCoachProfile();
 const input=d.querySelector('.lesson-name-input');assert(input);input.focus();input.setSelectionRange(0,2);
 api.renderLessonOptions();assert.equal(d.querySelector('.lesson-name-input'),input,'keyed React rows retain native editor identity');assert.equal(d.activeElement,input,'native focus remains on same editor');
 assert.equal(d.querySelector('#coachCustomSpecialties img'),null,'specialty renders as safe React text');
 assert(d.querySelector('#coachCustomSpecialties').textContent.includes('<img src=x>'));
 let changes=0;d.getElementById('coachTeachingDisciplines').addEventListener('change',()=>changes++);
 const check=d.querySelector('#coachTeachingDisciplines input');check.click();assert.equal(changes,1,'original native delegated event fires once');
 api.showLessonRowError(0,'duration','Invalid duration');assert.equal(d.querySelector('.lesson-row-error').textContent,'Invalid duration');
 api.renderLessonOptions();assert.equal(d.querySelector('.lesson-row-error'),null,'catalog repaint clears old row validation');
 assert.equal(JSON.stringify(api.readScheduleState()),before,'React projection never writes profile business state');
 api.disposeLessonErrors();api.disposeCoachProfileViews();assert.equal(d.querySelector('#lessonOptionsList').children.length,0);
 api.renderCoachProfile();assert(d.querySelector('.lesson-name-input'),'root can remount after cleanup');api.disposeCoachProfileViews();
 console.log('rh-profile-react PASS: actual keyed course editors/focus, safe specialty, native delegation exactly once, validation clearing, owner immutability and root remount.');
}finally{dom.window.close();}
