import assert from 'node:assert/strict';
import fs from 'node:fs';
import {page} from './coach-editor-support/page.mjs';
import {date} from './product-domain-support/fixture.mjs';
let id;
const p=await page({configure(b){id=b.command('s1','create-request',{coachId:'coach1',proposal:{date,start:'12:00',end:'12:30',location:'A',lessonId:'l30'},message:'<img src=x>literal'}).result.requestId;}});
try {
 p.api.requests.openCoachRequestWorkspace(id);
 const d=p.d, record=d.querySelector(`[data-request-id="${id}"]`), conversation=d.getElementById('coachRequestConversation');
 assert(conversation.textContent.includes('<img src=x>literal'));assert.equal(conversation.querySelector('img'),null);
 p.api.requestRender.renderCoachBookingRequests();assert.equal(d.querySelector(`[data-request-id="${id}"]`),record,'React keys reuse selected record');
 p.api.requests.openCoachRequestProposal();const input=d.getElementById('coachRequestLocation');input.value='raw IME draft';input.focus();
 p.api.requestRender.renderCoachBookingRequests();assert.equal(input.value,'raw IME draft');assert.equal(d.activeElement,input);
 for(const file of ['render.js','request-render.js','student-picker.js','calendar-render.js'])assert(!/innerHTML|dangerouslySetInnerHTML/.test(fs.readFileSync('js/coach/bookings/'+file,'utf8')),file);
}finally{p.api.app.initializeCoachApp().destroy();p.dom.window.close();}
console.log('React bookings PASS: actual role service entry, keyed request reuse, external text safety and native raw editor/focus preserved.');
