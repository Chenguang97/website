import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
const code=(await build({stdin:{resolveDir:process.cwd(),contents:`export {h} from './js/ui/react.js'; export * from './js/student/react-view-lifecycle.js';`},bundle:true,write:false,format:'iife',globalName:'viewTest'})).outputFiles[0].text;
const dom=new JSDOM('<div id="host"></div><select id="select"></select>',{runScripts:'outside-only',pretendToBeVisual:true});
try {
 let calls=0;
 const w=dom.window,d=w.document;w.eval(code);const api=w.viewTest,host=d.getElementById('host'),select=d.getElementById('select');
 api.renderInto(host,api.h('form',null,api.h('button',{id:'action',type:'button',onClick:()=>calls++},'Action'),api.h('textarea',{id:'raw',defaultValue:'initial'}),api.h('input',{id:'number',type:'text',defaultValue:'30'})));
 api.renderInto(select,[api.h('option',{key:'a',value:'a'},'A'),api.h('option',{key:'b',value:'b'},'B')]);
 d.getElementById('raw').value='eventless IME draft';d.getElementById('raw').setSelectionRange(2,7);d.getElementById('number').value='';select.value='b';
 d.getElementById('action').click();assert.equal(calls,1);
 const displayed=host.innerHTML, original=d.getElementById('raw');
 api.suspendStudentViews();assert.equal(host.innerHTML,displayed);assert.equal(d.getElementById('raw'),original);assert.equal(original.value,'eventless IME draft');assert.equal(select.value,'b','The still-visible select retains its native selection before controller cleanup captures drafts.');api.unmountFrom(host);api.unmountFrom(select);d.getElementById('action').click();assert.equal(calls,1,'Suspended original nodes have no React action listener.');api.resumeStudentViews();d.getElementById('action').click();assert.equal(calls,2,'Remount owns exactly one React action.');
 assert.equal(d.getElementById('raw').value,'eventless IME draft');assert.equal(d.getElementById('raw').selectionStart,2);assert.equal(d.getElementById('raw').selectionEnd,7);assert.equal(d.getElementById('number').value,'');assert.equal(select.value,'b');
 api.unmountFrom(host);api.unmountFrom(select);assert.equal(host.children.length,0);
 console.log('Student React resource lifecycle PASS: roots released with inert DOM retained, same-DOM recipes resumed, native blank/IME/select/selection retained; no business owner or command.');
} finally {dom.window.close();}
