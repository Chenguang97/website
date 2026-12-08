import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from './fixtures/owner-build.mjs';
import { JSDOM } from 'jsdom';
import { installStaticServiceTransport } from './fixtures/static-service.mjs';
const source = (await build({ stdin: { contents: `export { ready } from './js/student-entry.js'; export { initializeStudentApp } from './js/student/app.js';`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'studentExperience' })).outputFiles[0].text;
for (const full of [false, true]) {
  const dom = new JSDOM(fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), { url: `https://student.test/student/index.html${full ? '?access=full' : ''}`, runScripts: 'outside-only' });
  try {
    const w = dom.window, d = w.document;
    w.HTMLElement.prototype.scrollIntoView = () => {};
    installStaticServiceTransport(w); w.eval(source); await w.studentExperience.ready;
    assert.equal(w.studentExperience.initializeStudentApp().beforeLogout(), true);
    assert.equal(d.getElementById('studentCalendarToolbar').hidden, !full);
    assert.equal(d.getElementById('studentSpecialRequests').hidden, !full);
    if (full) {
      let commands = 0; const original = w.fetch; w.fetch = (...args) => { commands++; return original(...args); };
      const saved = JSON.stringify(Object.entries(w.localStorage));
      d.querySelector('[data-action="send-multi-coach-request"]').click();
      assert(d.getElementById('studentSpecialMessage').textContent.includes('未发送请求'));
      d.querySelector('[data-action="subscribe-opening"]').click();
      assert(d.getElementById('studentSpecialMessage').textContent.includes('未保存或发送通知'));
      assert.equal(d.querySelector('[data-coach-notification], [data-waitlist="subscribed"]'), null);
      assert.equal(JSON.stringify(Object.entries(w.localStorage)), saved); assert.equal(commands, 0);
    } else {
      assert(d.querySelector('.public-calendar-card'));
      assert(!/Maya|Alex|\$/.test(d.getElementById('studentSlots').textContent));
      assert(d.getElementById('studentHistoryControls').hidden);
    }
    w.studentExperience.initializeStudentApp().destroy();
  } finally { dom.window.close(); }
}
console.log('Student local/public PASS: explicit no-service logout port true, local special/waitlist never claim/send/persist success, public calendar contains no teacher/price and hides private history/special controls.');
