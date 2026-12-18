import assert from 'node:assert/strict';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM } from 'jsdom';
const source = (await build({stdin:{resolveDir:process.cwd(),contents:`export * from './js/ui/calendar-grid.js';export * from './js/ui/booking-list.js';export * from './js/ui/conversation-view.mjs';export * from './js/ui/booking-change-log.mjs';export {h,renderInto,unmountFrom} from './js/ui/react.js';`},bundle:true,write:false,format:'iife',globalName:'shared'})).outputFiles[0].text;
const page = new JSDOM('<div id="calendar"></div><div id="content"></div>',{runScripts:'outside-only',url:'https://ui.test'});
try {
 const w=page.window,d=w.document;w.eval(source);const api=w.shared,calendar=d.getElementById('calendar'),content=d.getElementById('content');
 for(let i=0;i<3;i++){
  api.renderWeekCalendarGrid(calendar,'2035-01-01','09:00','11:00',15);
  assert.equal(calendar.querySelectorAll('.calendar-day').length,7);assert.equal(calendar.querySelectorAll('.calendar-cell').length,56);
  const cell=calendar.querySelector('.calendar-cell');cell.classList.add('has-slot');api.setCalendarCellLocation(cell,'Zoom');
  const overlay=d.createElement('div');overlay.className='external-booking';calendar.append(overlay);
  api.renderCalendarLocationWatermarks(calendar);assert(calendar.contains(overlay));assert.equal(calendar.querySelector('.calendar-location-watermark-text').textContent,'ZOOM');
 }
 assert.equal(calendar.querySelectorAll('.external-booking').length,1,'New grid resets prior overlays, while same-projection watermark updates preserve callers overlays.');
 const slot={date:'2035-01-02',start:'09:07',end:'10:13'};
 api.renderInto(content,api.h(api.BookingListTime,{slot}));assert.equal(content.querySelector('time').getAttribute('datetime'),'2035-01-02T09:07');
 api.renderInto(content,api.h(api.ConversationEntries,{entries:[{kind:'message',own:false,name:'<img>',text:'<script>bad</script>'},{kind:'message',own:false,name:'<img>',text:'next'},{kind:'system',text:'unchanged'}]}));
 assert.equal(content.querySelectorAll('.conversation-avatar').length,1);assert(content.querySelector('.is-continued'));assert(!content.querySelector('script,img'));assert(content.textContent.includes('<script>bad</script>'));
 api.renderInto(content,api.h(api.BookingChangeLog,{log:[{actorId:'s',actorRole:'student',at:'2035-01-01T00:00:00Z',fields:['start','end'],before:{start:'09:07',end:'10:13'},after:{start:'10:07',end:'11:13'}}],viewerId:'s',timeZone:'UTC'}));
 assert(content.textContent.includes('你'));assert(content.textContent.includes('09:07–10:13'));assert.equal(content.querySelectorAll('.booking-change-entry').length,1);
 api.unmountFrom(content);api.unmountFrom(calendar);
} finally {page.window.close();}
console.log('React shared UI PASS: repeated calendar mounts with external overlays/watermarks, exact minute list, safe conversation/continuation and pure change-log projection.');
