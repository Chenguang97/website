import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildSync } from 'esbuild';
// The runtime and controls execute in the same isolated browser realm.
const bundle = buildSync({stdin:{contents:"export {mountAccountControl} from './js/service/account-control.js'",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'rhAuth'}).outputFiles[0].text;
const tick=()=>new Promise(done=>setTimeout(done,0));
for(const role of ['student','coach','admin']) {
 const errors=[], virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',error=>errors.push(error));
 const dom=new JSDOM('<nav class="role-page-nav account-page-nav"><a href="/">角色入口</a></nav><input id="other">',{pretendToBeVisual:true,runScripts:'outside-only',virtualConsole});const d=dom.window.document,w=dom.window;w.eval(bundle);const {mountAccountControl}=w.rhAuth;
 const style=d.createElement('style');style.textContent=fs.readFileSync('css/design-system.css','utf8');d.head.append(style);
 const resources=[];
 for(const [target,types]of [[d,['click','focusin','keydown','scroll']],[w,['resize']]]){
  const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target),listeners=new Map(types.map(type=>[type,new Set()]));resources.push(listeners);
  target.addEventListener=(type,fn,options)=>{listeners.get(type)?.add(fn);add(type,fn,options);};
  target.removeEventListener=(type,fn,options)=>{listeners.get(type)?.delete(fn);remove(type,fn,options);};
 }
 const host=d.querySelector('nav');const calls=[];let finish;
 const control=mountAccountControl({host,user:{name:'Current <name>',email:'real@example.test',role},endSession:action=>{calls.push(action);return new Promise(done=>{finish=done;});}});
 const trigger=d.querySelector('[data-account-trigger]'),panel=d.querySelector('[data-account-panel]'),logout=d.querySelector('[data-auth-logout]'),switcher=d.querySelector('[data-auth-switch]'),feedback=d.querySelector('[data-auth-switch-message]');
 try {
  assert.equal(mountAccountControl({host,user:{},endSession(){throw Error('duplicate');}}),control);
  assert.equal(trigger.type,'button');assert.equal(trigger.getAttribute('aria-expanded'),'false');assert.equal(trigger.getAttribute('aria-controls'),panel.id);assert.equal(panel.hidden,true);assert.equal(w.getComputedStyle(panel).display,'none');assert.equal(w.getComputedStyle(trigger).minHeight,'44px');
  assert.equal(d.querySelector('[data-auth-identity-field="name"]').textContent,'Current <name>');assert.equal(d.querySelector('[data-auth-identity-field="email"]').textContent,'real@example.test');assert.equal(d.querySelector('name'),null);
  trigger.focus();trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(panel.hidden,false);assert.equal(d.activeElement,logout);
  logout.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(d.activeElement,switcher);
  switcher.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(panel.hidden,true);assert.equal(d.activeElement,trigger);
  trigger.click();d.getElementById('other').focus();assert.equal(panel.hidden,true);assert.equal(d.activeElement.id,'other');
  trigger.click();d.body.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));assert.equal(panel.hidden,true);
  trigger.click();switcher.click();assert.deepEqual(calls,['switch']);assert.equal(logout.disabled,true);assert.equal(switcher.disabled,true);assert.equal(d.querySelector('[data-account-control]').getAttribute('aria-busy'),'true');logout.click();assert.equal(calls.length,1);
  trigger.click();d.getElementById('other').focus();finish({ok:false,message:'Logout failed; retained'});await tick();assert.equal(panel.hidden,false);assert.equal(feedback.textContent,'Logout failed; retained');assert.equal(d.activeElement.id,'other');assert.equal(logout.disabled,false);
  logout.click();finish({ok:false,cancelled:true});await tick();assert.equal(feedback.hidden,true);assert.equal(logout.disabled,false);
  switcher.click();const count=calls.length;control.destroy();finish({ok:false,message:'stale'});await tick();assert.equal(d.querySelector('[data-account-control]'),null);trigger.click();logout.click();assert.equal(calls.length,count,'destroyed nodes cannot run commands or stale callbacks');for(const map of resources)for(const listeners of map.values())assert.equal(listeners.size,0,'document/window dismissal resources released');
  control.destroy();const next=mountAccountControl({host,user:{name:'New',email:'new@test',role},endSession:async()=>({ok:false,cancelled:true})});assert.equal(d.querySelectorAll('[data-account-control]').length,1);next.destroy();for(const map of resources)for(const listeners of map.values())assert.equal(listeners.size,0,'remount cleanup symmetry');
  assert.deepEqual(errors,[], 'React controls must not emit browser errors');
 }finally{control.destroy();w.close();}
}
console.log('React account controls PASS: identical student/coach/admin disclosure, safe real identity, native-button/ARIA/44px, Arrow/Escape/outside/focus dismissal, no command on open/close, pending lock/error/cancel, dispose/remount and stale callbacks. jsdom/CSS only, physical pointer/layout remain parent QA.');
