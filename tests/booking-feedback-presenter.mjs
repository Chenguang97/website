import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { showFormMessage } from '../js/ui/form-message.js';
const isolated = new JSDOM('<p id="formMessage">decoy</p><p id="owned" hidden aria-live="polite" data-tone="keep">original</p>');
try {
  const d = isolated.window.document, node = d.getElementById('owned'), decoy = d.getElementById('formMessage');
  d.querySelector = () => { throw Error('Presenter must not query any document.'); };
  for (const message of ['<img src=x>', '', null, undefined, 0]) for (const error of [false, true]) {
    const expected = d.createElement('p'); expected.textContent = message;
    showFormMessage(node, message, error);
    assert.equal(node.textContent, expected.textContent);
    assert.equal(node.style.color, error ? 'var(--red)' : 'var(--green)');
    assert.equal(node.hidden, true); assert.equal(node.dataset.tone, 'keep'); assert.equal(node.getAttribute('aria-live'), 'polite');
    assert.equal(decoy.textContent, 'decoy'); assert.equal(node.children.length, 0);
  }
  showFormMessage(node, 'profile success', false, 'var(--brand)'); assert.equal(node.style.color, 'var(--brand)');
  showFormMessage(null, { toString() { throw Error('Null node must return without coercing text.'); } }, true);
} finally { isolated.window.close(); }
const bundle = await build({ stdin: { contents: `export { showFormMessage as showAvailabilityMessage, showCalendarFeedback, clearCalendarFeedback, renderAvailabilityStatus } from './js/coach/availability/status.js'; export { showProfileMessage, showProfileSaveFailure, setProfileSaving } from './js/coach/profile/status.js';`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', globalName: 'feedbackTest' });
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), { url: 'https://booking.test/coach/index.html', runScripts: 'outside-only' });
const channels = [];
try {
  const w = dom.window, d = w.document, timers = new Map(); let serial = 0;
  // jsdom lacks the browser message queue. Give React its normal scheduler
  // transport so the timer spy still observes every application timeout.

  w.MessageChannel = class extends MessageChannel {
    constructor() { super(); channels.push(this); }
  };
  w.setTimeout = (callback, delay) => { timers.set(++serial, { callback, delay }); return serial; };
  w.clearTimeout = id => timers.delete(id);
  w.eval(bundle.outputFiles[0].text); const api = w.feedbackTest;
  const availability = d.getElementById('formMessage'), profile = d.getElementById('profileMessage'), undo = d.getElementById('undoProfileChange'), calendar = d.getElementById('coachOpenOperationMessage');
  for (const error of [false, true]) for (const message of ['message', '', null]) {
    availability.hidden = true; availability.setAttribute('aria-live', 'polite');
    api.showAvailabilityMessage(message, error);
    assert.equal(availability.textContent, message || ''); assert.equal(availability.style.color, error ? 'var(--red)' : 'var(--green)');
    assert.equal(availability.dataset.tone, error ? 'error' : 'success'); assert(availability.hidden); assert.equal(availability.getAttribute('aria-live'), 'polite');
    for (const showUndo of [false, true]) {
      api.showProfileMessage(message, error, showUndo);
      assert.equal(profile.textContent, message || ''); assert.equal(profile.style.color, error ? 'var(--red)' : 'var(--brand)'); assert.equal(undo.hidden, !showUndo);
    }
  }
  api.showCalendarFeedback('copied'); assert.equal(calendar.hidden, false); assert.equal(calendar.dataset.tone, 'success'); assert.equal(timers.size, 1); assert.equal([...timers.values()][0].delay, 2000);
  [...timers.values()][0].callback(); assert.equal(calendar.hidden, true); assert.equal(calendar.textContent, ''); assert.equal(timers.size, 0);
  api.showCalendarFeedback('retry'); api.showCalendarFeedback('error', true); assert.equal(timers.size, 0); assert.equal(calendar.hidden, false); assert.equal(calendar.dataset.tone, 'error');
  api.clearCalendarFeedback(); assert(calendar.hidden); assert.equal(calendar.textContent, '');
  api.showProfileSaveFailure('storage failure'); assert.equal(profile.textContent, 'storage failure'); assert.equal(profile.style.color, 'var(--red)'); assert(undo.hidden);
  api.renderAvailabilityStatus('same status'); assert.equal(d.getElementById('availabilitySaveMessage').textContent, 'same status');
} finally { for (const {port1, port2} of channels) { port1.close(); port2.close(); } dom.window.close(); }
console.log('Booking feedback PASS: explicit node, literal/empty/null text and null node, red/green plus original profile brand, no implicit global id, unchanged hidden/aria/tone/undo and 2000ms success-only calendar timer.');
