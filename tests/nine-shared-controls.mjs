import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as cssTree from 'css-tree';
import {JSDOM} from 'jsdom';
const theme=fs.readFileSync('css/design-system.css','utf8');
const tokens=Object.fromEntries([...theme.split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([,k,v])=>[k,v]));
const resolve=css=>{for(let i=0;i<12;i++)css=css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g,(match,key,fallback)=>tokens[key]||fallback||match);return css;};
const sprites=new JSDOM(fs.readFileSync('assets/control-icons.svg','utf8'),{contentType:'image/svg+xml'});
assert.equal(sprites.window.document.querySelectorAll('#calendar-grid circle').length,6,'calendar icon contains a real dotted date grid');
for(const name of ['view-calendar','view-list','calendar-grid'])assert(sprites.window.document.getElementById(name));
sprites.window.close();
for(const role of ['student','coach']){
 const file=role+'/index.html', html=fs.readFileSync(file,'utf8');
 const styled=html.replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g,(_,href)=>`<style>${resolve(fs.readFileSync(path.resolve(role,href),'utf8'))}</style>`);
 const dom=new JSDOM(styled,{pretendToBeVisual:true,url:'https://shared.test/'+file});
 try{
  const d=dom.window.document;
  // jsdom does not evaluate viewport media queries. Apply only this new desktop
  // component block explicitly; physical text/badge rectangles are browser QA.
  if(role==='student') {
   const tree=cssTree.parse(fs.readFileSync('css/student-product.css','utf8'));
   const desktop=d.createElement('style');
   cssTree.walk(tree,{visit:'Atrule',enter(rule){if(rule.name==='media'&&cssTree.generate(rule.prelude)==='(min-width:761px)')desktop.textContent+=resolve(cssTree.generate(rule.block).slice(1,-1));}});
   d.head.append(desktop);
  }
  const style=n=>dom.window.getComputedStyle(n),tabs=d.querySelector('.primary-page-tabs');
  assert(tabs);assert.equal(style(tabs).padding,'8px');assert.equal(style(tabs).marginLeft,'21px');assert.equal(style(tabs).marginBottom,'20px');assert.equal(style(tabs).gap,'4px');
  assert.equal(tabs.querySelectorAll(':scope > button').length,role==='student'?4:3);
  for(const tab of tabs.querySelectorAll(':scope > button')){assert.equal(style(tab).fontSize,'14px');assert.equal(style(tab).padding,'9px 16px');assert.equal(style(tab).minHeight,'40px');}
  if(role==='student') {
   const request=d.getElementById('studentRequestsPanelTab'),badge=request.querySelector('[data-request-badge]');
   assert(badge);assert.equal(style(request).textAlign,'center');
   for(const tab of tabs.querySelectorAll(':scope > button'))assert.equal(style(tab).minWidth,'122px','Each desktop tab keeps the original 122px floor.');
   const dimensions=()=>[style(request).minWidth,style(tabs).gap,style(request).padding,style(request).minHeight];
   const initial=dimensions();
   for(const count of ['', '1', '12', '99+', '']) {
    badge.textContent=count;badge.hidden=!count;
    assert.deepEqual(dimensions(),initial,`Count ${count||'absent'} cannot change tab geometry.`);
    assert.equal(style(badge).display,count?'inline-flex':'none');
    if(count){assert.equal(style(badge).position,'absolute');assert.equal(style(badge).top,'2px');assert.equal(style(badge).right,'2px');assert.equal(style(badge).width,'26px');assert.equal(style(badge).padding,'0px 1px');assert.equal(style(badge).boxSizing,'border-box');assert.equal(26-parseFloat(style(badge).paddingLeft)-parseFloat(style(badge).paddingRight),24,'The fixed badge reserves 24px for 99+, exceeding the observed 21px text requirement without widening the tab.');assert.equal(style(badge).transform,'none');assert.equal(style(badge).marginLeft,'0px');assert.equal(style(badge).justifyContent,'center');}
    request.focus();assert.equal(d.activeElement,request);
   }
   const css=fs.readFileSync('css/student-product.css','utf8');
   assert.match(css,/@media \(max-width: 760px\)\s*\{\s*\.primary-page-tabs > #studentRequestsPanelTab \{ padding-right: 50px;/,'Mobile request padding remains unchanged.');
  }
  const groups=[...d.querySelectorAll('.date-navigation-actions')];assert.equal(groups.length,2);
  for(const group of groups){
   const buttons=[...group.querySelectorAll(':scope > button')];assert.equal(buttons.length,3);
   for(const [i,b]of buttons.entries()){
    assert.equal(b.type,'button');assert.equal(style(b).width,i===1?'76px':'44px');assert.equal(style(b).height,'44px');assert.equal(style(b).borderRadius,'8px');
    b.focus();assert.equal(d.activeElement,b);
    if(i===0||i===2){assert.equal(b.textContent,i===0?'‹':'›');assert(b.getAttribute('aria-label'));}
   }
   assert.deepEqual(buttons.map(button=>button.textContent.trim()),['‹','今天','›']);
   assert.equal(group.querySelector(':scope > button.date-nav-calendar'),null);
   const heading=group.parentElement.querySelector('.date-navigation-heading');
   const trigger=heading.querySelector('button.date-navigation-title');
   assert.equal(trigger.type,'button');assert(trigger.contains(d.getElementById(trigger.getAttribute('aria-labelledby'))));
   assert.equal(trigger.getAttribute('aria-haspopup'),'dialog');assert.equal(trigger.getAttribute('aria-expanded'),'false');
   assert(d.getElementById(trigger.getAttribute('aria-controls')).hidden);
   assert.equal(trigger.querySelector('use').getAttribute('href'),'../assets/control-icons.svg#calendar-grid');
   trigger.focus();assert.equal(d.activeElement,trigger);
  }
  const switches=[...d.querySelectorAll('.view-icon-switch')];assert.equal(switches.length,role==='coach'?2:1);
  for(const control of switches){
   const buttons=[...control.querySelectorAll(':scope > button')];assert.equal(buttons.length,2);
   assert.equal(buttons[0].querySelector('use').getAttribute('href'),'../assets/control-icons.svg#view-calendar');assert.equal(buttons[1].querySelector('use').getAttribute('href'),'../assets/control-icons.svg#view-list');
   for(const b of buttons){assert.equal(style(b).gap,'10px');assert.equal(style(b.querySelector('svg')).width,'17px');assert.equal(b.querySelector('svg').getAttribute('aria-hidden'),'true');assert.equal(b.querySelector('svg').getAttribute('focusable'),'false');}
  }
  if(role==='student'){
   assert.equal(d.querySelector('[data-history-view="list"]').getAttribute('aria-pressed'),'true');assert.equal(d.querySelector('[data-action="student-week"]').dataset.offset,'-7');assert.equal(d.querySelector('[data-history-calendar-step="-7"]').dataset.historyCalendarStep,'-7');
  }
 }finally{dom.window.close();}
}
console.log('Nine shared controls PASS: two real-page cascades; common main tabs/date geometry/real SVG grid; default list, native focus/ARIA and event attributes. Real same-viewport rect/zoom checks belong to nine-shared-browser.');
