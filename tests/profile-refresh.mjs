import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now } from './product-domain-support/fixture.mjs';

// Actual role entry, client, owner and backend business commands; transport and
// transactional memory store are test adapters, not HTTP/SQLite/browser proof.
const code = buildSync({ stdin: { contents: `
export { ready } from './js/coach-entry.js';
export async function api() { return {
 app: await import('./js/coach/app.js'), owner: await import('./js/core/state.js'),
 profile: await import('./js/coach/profile/save-controller.js'), photo: await import('./js/coach/profile/photo-controller.js'),
 service: await import('./js/coach/service-controller.js'),
 view: await import('./js/coach/profile/render.js'), fields: await import('./js/coach/profile/fields-controller.js'),
}; }
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'coachTest' }).outputFiles[0].text;
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const plain = value => JSON.parse(JSON.stringify(value));
async function page() {
  const backend = setup();
  const commands = [], errors = [];
  let delay = null, reject = false;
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
      w.confirm = () => true;
      w.fetch = async (url, options) => {
        const path = new URL(url).pathname;
        const actor = backend.store.findUserById('c1');
        if (path === '/api/auth/session') { return json({service:true,user:actor,csrfToken:'csrf'}); }
        if (path === '/api/bootstrap') {
          const snapshot=backend.service.bootstrap(actor, now);
          return json(snapshot);
        }
        if (path === '/api/commands') {
          const command = JSON.parse(options.body); commands.push(command);
          if (delay) { const wait = delay; delay=null; await wait; }
          if (reject) { reject=false; return json({ok:false,code:'revision-conflict',message:'conflict'},409); }
          try {
            const result = backend.service.execute(actor, command, now);
            return json(result);
          } catch(error) { return json({ok:false,code:error.code,message:error.message},error.status||500); }
        }
        throw Error(path);
      };
    },
  });
  dom.window.eval(code);
  await dom.window.coachTest.ready;
  const api = await dom.window.coachTest.api();
  return { dom, w:dom.window, d:dom.window.document, api, backend, commands, errors,
    hold() { let resolve; delay=new Promise(done=>{resolve=done;}); return resolve; }, reject(){reject=true;} };
}

function remote(p, label) {
 p.backend.store.transaction(()=>{const saved=p.backend.store.readWorkspace();saved.data.coachProfiles.coach1.bio='server '+label;saved.data.coachProfiles.coach1.name='Identity '+label;p.backend.store.writeWorkspace({expectedRevision:saved.revision,data:saved.data});});
}
for(const kind of ['native-bio','autofill-rate','lesson-row','new-course','ime']) {
 const p=await page();const {api,w,d,commands}=p;
 try {
  const form=d.getElementById('coachProfileForm'),bio=d.getElementById('coachBio');let node;
  if(kind==='native-bio'||kind==='ime') {node=bio;node.value='正在输入 '+kind;node.focus();node.setSelectionRange(2,4);if(kind==='ime'){node.dispatchEvent(new w.CompositionEvent('compositionstart',{bubbles:true,data:'输'}));node.dispatchEvent(new w.InputEvent('input',{bubbles:true,data:'输',isComposing:true}));}}
  if(kind==='autofill-rate'){node=d.getElementById('coachRate');node.value='123.45';node.focus();}
  if(kind==='lesson-row'){node=d.querySelector('.lesson-name-input');node.value='native row';node.focus();node.setSelectionRange(1,3);}
  if(kind==='new-course'){d.getElementById('openLessonOptionEditor').click();node=d.getElementById('lessonName');node.value='Uncommitted editor';node.focus();node.setSelectionRange(2,5);d.getElementById('lessonDuration').value='45';d.getElementById('lessonPrice').value='188.88';}
  const inputs=api.view.captureCoachProfileInputs(),start=node.selectionStart,end=node.selectionEnd,dirty=api.owner.readProfileState('coach1').dirty;
  assert.equal(api.view.hasUnprojectedCoachProfileInputs(),true);remote(p,kind);const store=JSON.stringify(p.backend.store.inspect());
  await api.service.refreshCoachService();
  assert.equal(api.owner.readProfileState('coach1').saved.bio,'server '+kind);
  assert.equal(d.getElementById('coachProfileName').textContent,'Real Coach','registered identity stays auth-derived without rebuilding editing fields');assert.equal(api.owner.readProfileState('coach1').saved.name,'Identity '+kind,'legacy display profile still receives saved facts');
  assert.equal(api.view.captureCoachProfileInputs(),inputs);assert.equal(d.activeElement,node);assert.equal(node.selectionStart,start);assert.equal(node.selectionEnd,end);
  assert.equal(api.owner.readProfileState('coach1').dirty,dirty,'refresh does not manufacture a business draft for native raw input');assert.equal(commands.length,0);assert.equal(JSON.stringify(p.backend.store.inspect()),store);
  if(kind==='new-course')assert.equal(d.getElementById('lessonOptionEditor').hidden,false);
  if(kind==='ime')node.dispatchEvent(new w.CompositionEvent('compositionend',{bubbles:true}));
  assert.deepEqual(p.errors,[]);
 }finally{api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
{
 const p=await page();const {api,w,d}=p;
 try {
  remote(p,'pristine');await api.service.refreshCoachService();assert.equal(d.getElementById('coachBio').value,'server pristine');assert.equal(api.view.hasUnprojectedCoachProfileInputs(),false);
  const bio=d.getElementById('coachBio');bio.value='submitted';bio.dispatchEvent(new w.Event('input',{bubbles:true}));const release=p.hold();const saving=api.profile.saveCoachProfile({preventDefault(){}});
  const price=d.querySelector('.lesson-price-input');price.value='188.88';price.focus(); // native/autofill value without change
  release();await saving;assert.equal(api.owner.readProfileState('coach1').dirty,true,'late ACK records raw-only editing intent');assert.equal(price.value,'188.88');assert.equal(d.activeElement,price);assert.equal(api.view.hasUnprojectedCoachProfileInputs(),true);
  await api.profile.saveCoachProfile({preventDefault(){}});assert.equal(api.owner.readProfileState('coach1').saved.lessonOptions[0].price,188.88);assert.equal(api.owner.readProfileState('coach1').dirty,false);assert.equal(api.view.hasUnprojectedCoachProfileInputs(),false,'unchanged accepted inputs become new view checkpoint without redraw');
  bio.value='later field';bio.dispatchEvent(new w.Event('input',{bubbles:true}));p.reject();await api.profile.saveCoachProfile({preventDefault(){}});assert.equal(api.owner.readProfileState('coach1').dirty,true);assert.equal(bio.value,'later field');
  api.app.initializeCoachApp().destroy();api.app.initializeCoachApp();assert.equal(bio.value,'later field','remount retains current owner/raw editing view');
  assert.deepEqual(p.errors,[]);
 }finally{api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
{
 const p=await page();const {api,w,d}=p;
 try {
  const readers=[];w.FileReader=class extends w.EventTarget {readAsDataURL(){readers.push(this);}abort(){this.dispatchEvent(new w.Event('abort'));}};
  w.Image=class extends w.EventTarget {width=100;height=100;set src(value){this.dispatchEvent(new w.Event('load'));}};
  w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,pendingPhoto';
  api.photo.openCoachPhotoDialog({currentTarget:d.getElementById('openCoachPhotoDialog')});Object.defineProperty(d.getElementById('coachPhotoFile'),'files',{configurable:true,value:[{type:'image/png'}]});
  const reading=api.photo.handleCoachPhotoFileChange();remote(p,'photo-pending');await api.service.refreshCoachService();assert.equal(d.getElementById('chooseCoachPhoto').textContent,'处理中…');assert.equal(d.getElementById('coachPhotoDialog').open,true);
  readers[0].result='data:image/png;base64,read';readers[0].dispatchEvent(new w.Event('load'));await reading;
  remote(p,'photo-candidate');await api.service.refreshCoachService();assert.equal(d.getElementById('confirmCoachPhoto').disabled,false);assert.match(d.getElementById('coachPhotoDialogPreview').style.backgroundImage,/pendingPhoto/);
  api.photo.confirmCoachPhoto();remote(p,'photo-confirmed');await api.service.refreshCoachService();assert.equal(api.owner.readProfileState('coach1').effective.photoUrl,'data:image/jpeg;base64,pendingPhoto');assert.equal(api.owner.readProfileState('coach1').dirty,true);
  assert.deepEqual(p.errors,[]);
 }finally{api.app.initializeCoachApp().destroy();p.dom.window.close();}
}
console.log('Profile refresh PASS (actual role entry/client/owner with mocked transport/memory service): pristine projection, native/IME/autofill/course raw inputs, focus/selection, no refresh writes, late ACK and final checkpoint, failure/remount, pending/candidate/confirmed photo protection. No browser/TCP claim.');
