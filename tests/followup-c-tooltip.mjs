import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { initializeArrangementTooltips } from '../js/coach/availability/arrangement-tooltips.js';
const dom=new JSDOM(fs.readFileSync('coach/index.html','utf8'),{pretendToBeVisual:true});
const w=dom.window,d=w.document,root=d.getElementById('coachArrangementMode'),inputs=[...root.querySelectorAll('input')],labels=inputs.map(n=>n.closest('label')),tips=[...root.querySelectorAll('[role="tooltip"]')];
const original=root.innerHTML, registrations=new Map();
const add=w.EventTarget.prototype.addEventListener,remove=w.EventTarget.prototype.removeEventListener;
w.EventTarget.prototype.addEventListener=function(type,fn,options){if([d,w,root].includes(this)){const set=registrations.get(this)||new Set();set.add(fn);registrations.set(this,set);}return add.call(this,type,fn,options);};
w.EventTarget.prototype.removeEventListener=function(type,fn,options){registrations.get(this)?.delete(fn);return remove.call(this,type,fn,options);};
const visible=()=>tips.filter(t=>!t.hidden),point=(type,target,relatedTarget=null)=>target.dispatchEvent(new w.MouseEvent(type,{bubbles:true,relatedTarget}));
let controller;
try {
 controller=initializeArrangementTooltips(root);assert.equal(initializeArrangementTooltips(root),controller);assert.equal(visible().length,0);
 inputs[0].focus();assert.deepEqual(visible(),[tips[0]],'keyboard/programmatic focus description');
 point('pointerover',labels[1],labels[0]);assert.deepEqual(visible(),[tips[1]],'hover replaces old focused explanation');
 point('pointerout',labels[1],d.body);assert.equal(visible().length,0,'leave closes even while former radio retains focus');
 for(let i=0;i<30;i++){const n=i%2;point('pointerover',labels[n],labels[1-n]);assert.deepEqual(visible(),[tips[n]]);point('pointerout',labels[n],labels[1-n]);assert.equal(visible().length,0);}
 point('pointerover',labels[0],d.body);point('pointerdown',inputs[0]);inputs[0].focus();labels[0].click();point('pointerout',labels[0],d.body);assert.equal(visible().length,0,'click then leave has no focus-within residue');
 d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',bubbles:true}));inputs[1].focus();assert.deepEqual(visible(),[tips[1]]);
 inputs[1].dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(visible().length,0,'mode switching dismisses old explanation');
 inputs[0].focus();assert.deepEqual(visible(),[tips[0]]);inputs[0].dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(visible().length,0);assert.equal(d.activeElement,inputs[0],'Escape never steals native radio focus');
 for(const [target,type]of [[w,'blur'],[w,'resize'],[d,'scroll'],[d,'visibilitychange']]){point('pointerover',labels[0],d.body);assert.equal(visible().length,1);target.dispatchEvent(new w.Event(type));assert.equal(visible().length,0,type);}
 point('pointerover',labels[0],d.body);d.getElementById('availabilityWeekTrigger').click();assert.equal(visible().length,0,'next real control remains reachable and dismisses explanation');
 assert.equal(inputs[0].getAttribute('aria-describedby'),tips[0].id);assert.equal(inputs[1].getAttribute('aria-describedby'),tips[1].id);
 assert.equal(tips[0].textContent,'设置每周固定的开放时段，在生效日期范围内按周重复。');assert.equal(tips[1].textContent,'仅调整所选日期的开放时段，不影响每周规则及其他日期。');
 controller.destroy();controller.destroy();assert.equal(root.innerHTML,original,'destroy restores original hidden/style state');
 for(const set of registrations.values())assert.equal(set.size,0,'all owned listeners removed');
 const old=controller;controller=initializeArrangementTooltips(root);point('pointerover',labels[1],d.body);old.close();assert.deepEqual(visible(),[tips[1]],'stale controller cannot dismiss remounted owner');controller.destroy();
 console.log('followup-c-tooltip PASS: one tooltip across keyboard/hover, 30 rapid switches, click+leave/change/Escape/outside/blur/resize/scroll dismissal, original accessible descriptions and lifecycle/remount cleanup.');
}finally{controller?.destroy();dom.window.close();}
