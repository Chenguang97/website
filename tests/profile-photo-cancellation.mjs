import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';
const bundle=(await build({stdin:{contents:`export * from './js/coach/profile/photo-controller.js';export * from './js/coach/profile/draft.js';export {renderCoachProfile} from './js/coach/profile/render.js';export {readProfileState,publishCoachProfileDraft,fixture} from './js/core/state.js';export {currentCoachId} from './js/core/config.js';export {initializeCoachApp} from './js/coach/app.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'photoCase'})).outputFiles[0].text;
function page() {
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync('coach/index.html','utf8'),{url:'https://photo.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});const w=dom.window,d=w.document,readers=[],images=[],resources=new Set();let encoded='initial',aborts=0,draws=0,decodePending=false;const storage=new Map();
 Object.defineProperty(w,'localStorage',{value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)}});
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 class Target extends w.EventTarget {callbacks=[];addEventListener(type,fn,opts){super.addEventListener(type,fn,opts);this.callbacks.push([type,fn]);resources.add(fn);}removeEventListener(type,fn,opts){super.removeEventListener(type,fn,opts);resources.delete(fn);}}
 w.FileReader=class extends Target {readyState=0;readAsDataURL(file){this.file=file;this.readyState=1;readers.push(this);}abort(){aborts++;this.readyState=2;this.dispatchEvent(new w.Event('abort'));}};
 w.Image=class extends Target {width=1040;height=520;constructor(){super();images.push(this);}set src(value){this.source=value;if(value&&!decodePending)this.dispatchEvent(new w.Event('load'));}};
 w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){draws++;}});w.HTMLCanvasElement.prototype.toDataURL=function(type,quality){assert.equal(type,'image/jpeg');assert.equal(quality,.82);assert.equal(this.width,520);assert.equal(this.height,260);return 'data:image/jpeg;base64,'+encoded;};
 const closeListeners=new Set(),dialog=d.getElementById('coachPhotoDialog'),add=dialog.addEventListener.bind(dialog),remove=dialog.removeEventListener.bind(dialog);dialog.addEventListener=(type,fn,options)=>{if(type==='close')closeListeners.add(fn);return add(type,fn,options);};dialog.removeEventListener=(type,fn,options)=>{if(type==='close')closeListeners.delete(fn);return remove(type,fn,options);};
 w.eval(bundle);const api=w.photoCase,owner=api.initializeCoachPhotoController(),id=api.currentCoachId,el=id=>d.getElementById(id),trigger=el('openCoachPhotoDialog');api.renderCoachProfile();
 const plain=x=>JSON.parse(JSON.stringify(x));const baseline=plain(api.readProfileState(id).saved);baseline.unknown={retain:['original']};baseline.photoUrl='data:image/jpeg;base64,original';assert.equal(api.publishCoachProfileDraft(id,baseline).ok,true);api.discardProfileEdit();api.renderCoachProfile();
 const saved=JSON.stringify(api.readProfileState(id).saved),history=()=>JSON.stringify(api.fixture.inspectHistory('coach-profile',{peek:true})),stored=()=>JSON.stringify([...storage]);
 function open(){owner.openCoachPhotoDialog({currentTarget:trigger});}
 function select(type='image/png'){Object.defineProperty(el('coachPhotoFile'),'files',{configurable:true,value:[{type}]});const promise=owner.handleCoachPhotoFileChange();return {promise,reader:readers.at(-1)};}
 async function finish(read,label){encoded=label;read.reader.readyState=2;read.reader.result='data:image/png;base64,'+label;read.reader.dispatchEvent(new w.Event('load'));await read.promise;}
 function hostile(target,type='load'){if(type==='load'&&'readyState' in target){target.readyState=2;target.result ||= 'data:image/png;base64,late';}for(const [name,fn] of target.callbacks)if(name===type)fn(new w.Event(name));}
 const view=()=>JSON.stringify({preview:el('coachPhotoDialogPreview').style.backgroundImage,message:el('photoMessage').textContent,color:el('photoMessage').style.color,choose:el('chooseCoachPhoto').textContent,busy:el('chooseCoachPhoto').disabled,confirm:el('confirmCoachPhoto').disabled});
 const unchanged=()=>{assert.equal(JSON.stringify(api.readProfileState(id).saved),saved);assert.equal(api.readProfileState(id).draft,null);};
 return {api,owner,w,d,el,id,open,select,finish,hostile,view,unchanged,history,stored,resources,readers,images,errors,closeListeners,saved,get aborts(){return aborts;},get draws(){return draws;},encode:v=>encoded=v,decode:v=>decodePending=v,close(){owner.destroy();assert.equal(resources.size,0,'reader/image listeners released');assert.equal(closeListeners.size,0,'native close listener released with controller');dom.window.close();}};
}
// Strong desired-behavior regression: this fails on the preserved stage1 code.
{
 const p=page();try{p.open();const a=p.select(),history=p.history(),stored=p.stored();p.owner.closeCoachPhotoDialog();const closed=p.view();p.hostile(a.reader);await a.promise;assert.equal(p.view(),closed,'cancelled A must not revive candidate/preview/confirmation/message/busy');assert.equal(p.resources.size,0);assert.equal(p.aborts,1);p.unchanged();assert.equal(p.history(),history);assert.equal(p.stored(),stored);}finally{p.close();}
}
{
 const p=page();try{p.open();const a=p.select();p.owner.closeCoachPhotoDialog();p.open();const b=p.select(),stored=p.stored(),history=p.history();await p.finish(b,'B');const current=p.view(),focus=p.d.activeElement;p.hostile(a.reader);p.hostile(a.reader,'error');await a.promise;assert.equal(p.view(),current,'late A cannot replace successful B or its feedback');assert.strictEqual(p.d.activeElement,focus);p.unchanged();p.owner.confirmCoachPhoto();assert.equal(p.api.readProfileEdit().photoUrl,'data:image/jpeg;base64,B');assert.deepEqual(JSON.parse(JSON.stringify(p.api.readProfileEdit().unknown)),{retain:['original']});assert.equal(p.api.readProfileState(p.id).dirty,true);assert.equal(JSON.stringify(p.api.readProfileState(p.id).saved),p.saved);assert.equal(p.stored(),stored);assert.equal(p.history(),history);assert.equal(p.resources.size,0);}finally{p.close();}
}
for(const mode of ['replace','cancel','native-close','reopen']) {
 const p=page();try{p.open();const a=p.select();if(mode==='cancel'){p.owner.handleCoachPhotoDialogCancel();p.el('coachPhotoDialog').close();p.open();}if(mode==='native-close'){p.el('coachPhotoDialog').close();p.open();}if(mode==='reopen'){p.open();}const b=p.select();const busy=p.view();p.hostile(a.reader);p.hostile(a.reader,'error');await a.promise;assert.equal(p.view(),busy,mode+': retired completion must not end B busy state');await p.finish(b,'B-'+mode);p.owner.confirmCoachPhoto();assert.equal(p.api.readProfileEdit().photoUrl,'data:image/jpeg;base64,B-'+mode);assert.equal(p.resources.size,0);}finally{p.close();}
}
{
 const p=page();try{p.open();const a=p.select();const b=p.select();b.reader.dispatchEvent(new p.w.Event('error'));await b.promise;assert.equal(p.el('photoMessage').textContent,'照片读取失败，请换一张图片。');const error=p.view();p.hostile(a.reader);await a.promise;assert.equal(p.view(),error,'retired A must not replace current B error/retry state');const c=p.select();await p.finish(c,'retryC');assert.equal(p.el('confirmCoachPhoto').disabled,false);p.owner.confirmCoachPhoto();assert.equal(p.api.readProfileEdit().photoUrl,'data:image/jpeg;base64,retryC');}finally{p.close();}
}
{
 const p=page();try{p.open();const a=p.select();const invalid=p.select('text/plain');await invalid.promise;assert.equal(p.el('photoMessage').textContent,'请选择图片文件。');const view=p.view();p.hostile(a.reader);await a.promise;assert.equal(p.view(),view);assert.equal(p.resources.size,0);p.unchanged();}finally{p.close();}
}
for(const phase of ['reader','decode','queued']) {
 const p=page();try{p.open();p.decode(phase==='decode');const a=p.select();let image;
  if(phase==='decode'){a.reader.readyState=2;a.reader.result='data:image/png;base64,A';a.reader.dispatchEvent(new p.w.Event('load'));image=p.images.at(-1);assert(p.resources.size>0);}
  if(phase==='queued'){p.encode('A');a.reader.readyState=2;a.reader.result='data:image/png;base64,A';a.reader.dispatchEvent(new p.w.Event('load'));}
  p.owner.closeCoachPhotoDialog();const draws=p.draws;p.open();const b=phase==='queued'?p.select():null;const before=p.view();p.hostile(a.reader);if(image){assert.equal(image.source,'');p.hostile(image);p.hostile(image,'error');}await a.promise;assert.equal(p.view(),before,phase+': stale completion cannot affect reopened editor');assert.equal(p.draws,draws,'retired callback cannot start canvas work');if(b){await p.finish(b,'B-after-queuedA');p.owner.confirmCoachPhoto();assert.equal(p.api.readProfileEdit().photoUrl,'data:image/jpeg;base64,B-after-queuedA');}else p.unchanged();assert.equal(p.resources.size,0);
 }finally{p.close();}
}
{
 const p=page();try{p.open();p.owner.handleCoachPhotoDialogCancel();p.el('coachPhotoDialog').close();p.open();const focus=p.d.activeElement;await new Promise(done=>p.w.setTimeout(done,1));assert.strictEqual(p.d.activeElement,focus,'old native cancel focus timer cannot escape the reopened dialog');
 const a=p.select(),aborts=p.aborts;p.owner.destroy();assert.equal(p.aborts,aborts+1);const replacement=p.api.initializeCoachPhotoController();replacement.openCoachPhotoDialog({currentTarget:p.el('openCoachPhotoDialog')});const before=p.view();p.hostile(a.reader);await a.promise;assert.equal(p.view(),before);assert.equal(p.resources.size,0);replacement.destroy();assert.deepEqual(p.errors,[]);
 }finally{p.close();}
}
{
 const p=page();try{p.open();p.owner.closeCoachPhotoDialog();p.open();const b=p.select(),before=p.view();p.el('coachPhotoDialog').dispatchEvent(new p.w.Event('close'));assert.equal(p.view(),before,'queued old native close event cannot invalidate reopened B');await p.finish(b,'B-native-queue');p.owner.confirmCoachPhoto();assert.equal(p.api.readProfileEdit().photoUrl,'data:image/jpeg;base64,B-native-queue');}finally{p.close();}
}
{
 const p=page();let app;try{app=p.api.initializeCoachApp();p.open();const a=p.select();const cancel=new p.w.Event('cancel',{cancelable:true});p.el('coachPhotoDialog').dispatchEvent(cancel);assert.equal(cancel.defaultPrevented,false);p.el('coachPhotoDialog').close();const before=p.view();p.hostile(a.reader);await a.promise;assert.equal(p.view(),before,'actual app native cancel binding invalidates old work');await new Promise(done=>p.w.setTimeout(done,1));assert.equal(p.d.activeElement,p.el('openCoachPhotoDialog'));p.unchanged();assert.deepEqual(p.errors,[]);}finally{app?.destroy();p.close();}
}
console.log('Photo cancellation PASS: close/cancel/native close/reopen/replace invalidate requests; stale reader/error/image/canvas/queued completion cannot change B preview/message/busy/confirm/focus; error/invalid/retry, draft-only confirm/unknown fields, saved/history/storage isolation, resource cleanup and destroy/remount. jsdom/capability mocks, no browser claim.');
