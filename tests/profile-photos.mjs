import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM, VirtualConsole } from 'jsdom';
import { loadProfilePhoto } from '../js/coach/profile/image.js';
// Service-only capabilities: no document, elements, state or global browser constructors.
const pending = [], canvases = [];
const capabilities = {
  createFileReader() {
    const reader = new EventTarget(); reader.result = 'data:image/png;base64,input';
    reader.readAsDataURL = file => { reader.file = file; pending.push(reader); };
    return reader;
  },
  createImage() {
    const image = new EventTarget(); image.width = 1040; image.height = 520;
    Object.defineProperty(image, 'src', { set() { image.dispatchEvent(new Event('load')); } }); return image;
  },
  createCanvas() {
    const canvas = { getContext: () => ({ drawImage: (...args) => { canvas.draw = args; } }), toDataURL: (...args) => { canvas.encode = args; return 'data:image/jpeg;base64,output'; } };
    canvases.push(canvas); return canvas;
  },
};
assert.equal((await loadProfilePhoto(null, capabilities)).reason, 'empty');
assert.equal((await loadProfilePhoto({ type: 'text/plain' }, capabilities)).reason, 'type');
const file = { type: 'image/png', name: 'photo.png' };
const result = loadProfilePhoto(file, capabilities); assert.equal(pending[0].file, file);
pending[0].dispatchEvent(new Event('load')); assert.equal((await result).photoUrl, 'data:image/jpeg;base64,output');
assert.equal(canvases[0].width, 520); assert.equal(canvases[0].height, 260); assert.deepEqual(canvases[0].encode, ['image/jpeg', 0.82]);
const failed = loadProfilePhoto(file, capabilities); pending[1].dispatchEvent(new Event('error')); assert.equal((await failed).reason, 'read');

const bundle = (await build({ stdin: { contents: `
  export * from './js/coach/profile/photo-controller.js';
  export * from './js/coach/profile/draft.js';
  export { renderCoachProfile } from './js/coach/profile/render.js';
  export { readProfileState } from './js/core/state.js';
  export { initializeCoachApp } from './js/coach/app.js';
  export { currentCoachId } from './js/core/config.js';
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'photoTest' })).outputFiles[0].text;
const dom = new JSDOM(readFileSync('coach/index.html', 'utf8'), { url: 'https://photo.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
try {
  const w = dom.window, d = w.document, readers = [];
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  let aborts = 0;
  const images = [], resources = new Set();
  class TrackedTarget extends w.EventTarget {
    callbacks = [];
    addEventListener(type, handler, options) { super.addEventListener(type, handler, options); this.callbacks.push({ type, handler }); resources.add(handler); }
    removeEventListener(type, handler, options) { super.removeEventListener(type, handler, options); resources.delete(handler); }
  }
  w.FileReader = class extends TrackedTarget {
    readyState = 0;
    readAsDataURL(file) { this.file = file; this.readyState = 1; readers.push(this); }
    abort() { aborts++; this.readyState = 2; this.dispatchEvent(new w.Event('abort')); }
  };
  w.Image = class extends TrackedTarget {
    constructor() { super(); images.push(this); }
    width = 200; height = 100;
    set src(value) { this.dispatchEvent(new w.Event('load')); }
  };
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,chosen';
  w.eval(bundle); const api = w.photoTest, id = api.currentCoachId;
  const el = id => d.getElementById(id), trigger = el('openCoachPhotoDialog');
  const setFile = file => Object.defineProperty(el('coachPhotoFile'), 'files', { configurable: true, value: file ? [file] : [] });
  const saved = JSON.stringify(api.readProfileState(id).saved); api.renderCoachProfile();
  api.openCoachPhotoDialog({ currentTarget: trigger });
  assert.equal(d.activeElement, el('chooseCoachPhoto')); assert.equal(api.readProfileState(id).draft, null);
  setFile({ type: 'text/plain' }); await api.handleCoachPhotoFileChange();
  assert.equal(el('photoMessage').textContent, '请选择图片文件。'); assert.equal(el('confirmCoachPhoto').disabled, true);
  setFile(file); const request = api.handleCoachPhotoFileChange();
  assert.equal(el('chooseCoachPhoto').textContent, '处理中…'); readers[0].result = 'data:image/png;base64,read'; readers[0].dispatchEvent(new w.Event('load')); await request;
  assert.equal(el('confirmCoachPhoto').disabled, false); assert.equal(api.readProfileState(id).draft, null, 'selection does not apply before confirmation');
  api.confirmCoachPhoto(); assert.equal(api.readProfileEdit().photoUrl, 'data:image/jpeg;base64,chosen'); assert.equal(d.activeElement, trigger);
  assert.equal(JSON.stringify(api.readProfileState(id).saved), saved); assert.equal(el('coachPhotoDialog').open, false);
  api.discardProfileEdit(); api.openCoachPhotoDialog({ currentTarget: trigger }); setFile(file);
  const cancelRequest = api.handleCoachPhotoFileChange(); api.closeCoachPhotoDialog();
  assert.equal(api.readProfileState(id).draft, null); assert.equal(el('confirmCoachPhoto').disabled, true);
  readers[1].result = 'data:image/png;base64,late'; readers[1].dispatchEvent(new w.Event('load')); await cancelRequest;
  // PHOTO-CANCEL-RACE: the previous-ready snapshot retains the old characterization.
  assert.equal(el('coachPhotoDialog').open, false); assert.equal(el('confirmCoachPhoto').disabled, true, 'cancelled read cannot revive a confirmation candidate');
  assert.equal(api.readProfileState(id).draft, null);
  api.openCoachPhotoDialog({ currentTarget: trigger }); assert.equal(el('confirmCoachPhoto').disabled, true, 'new open resets candidate');
  setFile(file); const readFailure = api.handleCoachPhotoFileChange(); readers[2].dispatchEvent(new w.Event('error')); await readFailure;
  assert.equal(el('photoMessage').textContent, '照片读取失败，请换一张图片。'); assert.equal(el('chooseCoachPhoto').disabled, false);
  api.handleCoachPhotoDialogCancel(); await new Promise(resolve => w.setTimeout(resolve, 1)); assert.equal(d.activeElement, trigger);
  assert.equal(JSON.stringify(api.readProfileState(id).saved), saved);
  assert.equal(resources.size, 0, 'settled reads release all owned FileReader/Image listeners');
  // PHOTO-CANCEL-RACE: stale A cannot replace B after ordinary cancel/reopen.
  api.closeCoachPhotoDialog();api.openCoachPhotoDialog({ currentTarget: trigger });setFile(file);
  const oldSelection=api.handleCoachPhotoFileChange(),oldSelectionReader=readers.at(-1);
  api.closeCoachPhotoDialog();api.openCoachPhotoDialog({ currentTarget: trigger });setFile(file);
  const newSelection=api.handleCoachPhotoFileChange(),newSelectionReader=readers.at(-1);
  w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,newSelection';
  newSelectionReader.result='data:image/png;base64,new';newSelectionReader.dispatchEvent(new w.Event('load'));await newSelection;
  assert.match(el('coachPhotoDialogPreview').style.backgroundImage,/newSelection/);
  w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,oldSelection';
  oldSelectionReader.result='data:image/png;base64,old';oldSelectionReader.dispatchEvent(new w.Event('load'));await oldSelection;
  assert.match(el('coachPhotoDialogPreview').style.backgroundImage,/newSelection/,'cancel/reopen keeps newer B candidate when old A finishes');
  assert.equal(api.readProfileState(id).draft,null,'late preview still waits for explicit confirm');
  assert.equal(JSON.stringify(api.readProfileState(id).saved),saved);
  api.closeCoachPhotoDialog();w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,chosen';
  assert.equal(resources.size,0);

  // Exercise the exact app integration contract without editing the parallel app owner.
  // The parent must register photo.destroy with app scope; this test invokes both handles.
  el('coachPhotoDialog').close();
  const app = api.initializeCoachApp(), owner = api.initializeCoachPhotoController();
  assert.strictEqual(api.initializeCoachPhotoController(), owner);
  owner.openCoachPhotoDialog({ currentTarget: trigger }); setFile(file);
  const abortsBeforePendingRead = aborts;
  const pendingRead = owner.handleCoachPhotoFileChange(), retiredReader = readers.at(-1);
  owner.handleCoachPhotoDialogCancel();
  let focusWrites = 0;
  const nativeFocus = w.HTMLElement.prototype.focus;
  w.HTMLElement.prototype.focus = function (...args) { focusWrites++; return nativeFocus.apply(this, args); };
  app.destroy(); owner.destroy(); owner.destroy();
  assert.equal(resources.size, 0); assert.equal(aborts, abortsBeforePendingRead + 1, "cancel and teardown abort a pending reader exactly once");
  const afterDestroy = el('chooseCoachPhoto').textContent;
  api.openCoachPhotoDialog({ currentTarget: trigger });
  assert.equal(el('chooseCoachPhoto').textContent, afterDestroy, 'disposed facade does not implicitly recreate an owner');
  const replacement = api.initializeCoachPhotoController(); assert.notStrictEqual(replacement, owner);
  replacement.openCoachPhotoDialog({ currentTarget: trigger }); focusWrites = 0;
  const mutations = [];
  const observer = new w.MutationObserver(records => mutations.push(...records)); observer.observe(d.body, { childList: true, subtree: true, attributes: true, characterData: true });
  const stable = api.readProfileState(id);
  for (const { type, handler } of retiredReader.callbacks) handler(new w.Event(type));
  owner.openCoachPhotoDialog({ currentTarget: trigger }); owner.confirmCoachPhoto(); owner.closeCoachPhotoDialog();
  await pendingRead; await new Promise(resolve => w.setTimeout(resolve, 1));
  assert.strictEqual(api.readProfileState(id), stable); assert.equal(focusWrites, 0, 'teardown cancels deferred focus restore');
  assert.equal(mutations.length + observer.takeRecords().length, 0, 'retired callbacks must not mutate replacement owner DOM'); observer.disconnect();
  assert.equal(el('confirmCoachPhoto').disabled, true);
  // A decoded image still pending load must also release its listeners and old source.
  w.Image = class extends TrackedTarget {
    width = 200; height = 100;
    constructor() { super(); images.push(this); }
    set src(value) { this.source = value; }
  };
  setFile(file); const pendingDecode = replacement.handleCoachPhotoFileChange();
  const decodeReader = readers.at(-1); decodeReader.readyState = 2; decodeReader.result = 'data:image/png;base64,decode'; decodeReader.dispatchEvent(new w.Event('load'));
  const retiredImage = images.at(-1); assert.ok(resources.size > 0);
  replacement.destroy(); assert.equal(resources.size, 0); assert.equal(retiredImage.source, '');
  const fresh = api.initializeCoachPhotoController(); fresh.openCoachPhotoDialog({ currentTarget: trigger });
  let canvasCalls = 0; const nativeCanvas = w.HTMLCanvasElement.prototype.getContext;
  w.HTMLCanvasElement.prototype.getContext = function (...args) { canvasCalls++; return nativeCanvas.apply(this, args); };
  for (const { type, handler } of retiredImage.callbacks) handler(new w.Event(type));
  await pendingDecode; assert.equal(canvasCalls, 0); assert.equal(el('confirmCoachPhoto').disabled, true);
  // Completion queued just before unmount cannot apply its already produced result.
  w.Image = class extends TrackedTarget { width = 200; height = 100; set src(value) { this.dispatchEvent(new w.Event('load')); } };
  setFile(file); const queuedResult = fresh.handleCoachPhotoFileChange();
  readers.at(-1).readyState = 2; readers.at(-1).result = 'data:image/png;base64,queued'; readers.at(-1).dispatchEvent(new w.Event('load'));
  fresh.destroy(); const last = api.initializeCoachPhotoController(); last.openCoachPhotoDialog({ currentTarget: trigger });
  await queuedResult; assert.equal(el('confirmCoachPhoto').disabled, true); assert.equal(resources.size, 0);
  assert.strictEqual(api.readProfileState(id), stable); last.destroy();
  process.stdout.write('Profile photos PASS: explicit File/capabilities, 520px JPEG/0.82, structured failures, actual controller selection/confirmation/cancel/focus/read retry, saved isolation, app teardown/reinit, listener/reader/image/timer cleanup, stale callbacks and queued completions inert; ordinary cancel/replace race fixed with resource invalidation.\n');
} finally { dom.window.close(); }
