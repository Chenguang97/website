import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
const cssFile = file => fs.readFileSync(file,'utf8').replace(/@import\s+url\("([^"]+)"\);/g, (_,ref)=>cssFile(path.resolve(path.dirname(file),ref)));
// Check actual two-page cascade (including CSS imports), not a detached copy.
const theme=fs.readFileSync('css/design-system.css','utf8');
const tokens=Object.fromEntries([...theme.split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([,k,v])=>[k,v]));
const resolve=css=>{for(let i=0;i<12;i++)css=css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g,(m,k,f)=>tokens[k]||f||m);return css;};
const rects=[];
for(const role of ['student','coach']) {
 const html=fs.readFileSync(`${role}/index.html`,'utf8').replace(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g,(_,ref)=>`<style>${resolve(cssFile(path.resolve(role,ref)))}</style>`);
 const dom=new JSDOM(html,{pretendToBeVisual:true});
 try {
  const d=dom.window.document;
  const card=d.createElement('article');card.className=`${role==='student'?'student-mini-booking':'coach-booking-card'} booking-list-card`;
  card.innerHTML='<div class="booking-list-time"><time class="booking-list-start">09:00</time><span class="booking-list-end">至 09:30</span></div><div class="booking-list-info"><div class="booking-list-person"><h4>LongUnbrokenName</h4><span class="booking-list-status" data-status-tone="ended">已结束</span></div><p class="booking-list-location"><svg class="booking-list-location-icon"></svg><span>VeryLongActualLocation</span></p><p class="booking-list-note"><span>备注：</span>long note</p></div><div class="booking-list-actions"><span class="booking-list-price">$60</span><button type="button" class="ghost-button">修改</button></div>';
  d.querySelector(role==='student'?'#studentOwnBookings':'#coachSlots').append(card);
  const style=n=>dom.window.getComputedStyle(n);
  assert.equal(style(card).display,'grid');assert.equal(style(card).gridTemplateColumns,'108px minmax(0, 1fr) 132px');
  assert.equal(parseFloat(style(card).minWidth),0);assert.equal(style(card.querySelector('.booking-list-info')).overflowWrap,'anywhere');
  assert.notEqual(style(card.querySelector('h4')).whiteSpace,'nowrap', 'names wrap instead of being clipped');
  assert.equal(style(card.querySelector('.booking-list-location-icon')).width,'14px');
  assert.equal(style(card.querySelector('.booking-list-status')).display,'inline-flex');
  assert.equal(style(card.querySelector('.booking-list-start')).fontSize,'19px');
  assert.equal(style(card.querySelector('.booking-list-actions')).flexDirection,'column');
  const button=card.querySelector('button');button.focus();assert.equal(d.activeElement,button,'native action remains focusable');
  rects.push(['display','gridTemplateColumns','gap','padding','borderRadius'].map(key=>style(card)[key]));
 } finally { dom.window.close(); }
}
assert.deepEqual(rects[0],rects[1],'same shared list geometry in both real page cascades');
console.log('seven-lists-styles PASS: actual imported two-page cascades share card geometry/type/icon/status; wrap safeguards/native focus. Real rect/viewport/zoom/overflow checked separately by parent headless browser.');
