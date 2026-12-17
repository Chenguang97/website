import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { freshStudentExperience } from './fixtures/student-experience.mjs';

for (const [role, ids] of [
  ['coach', ['availabilityWeekTrigger', 'coachScheduleDateTrigger']],
  ['student', ['studentDateTrigger', 'studentHistoryDateTrigger']],
]) {
  const page = new JSDOM(fs.readFileSync(`${role}/index.html`, 'utf8'));
  try {
    const d = page.window.document;
    for (const id of ids) {
      const trigger = d.getElementById(id), label = d.getElementById(trigger.getAttribute('aria-labelledby'));
      assert.equal(trigger.tagName, 'BUTTON'); assert.equal(trigger.type, 'button');
      assert.deepEqual([...trigger.children].map(node => node.classList[0]), ['date-navigation-icon', 'date-navigation-label', 'date-navigation-chevron']);
      assert.equal(trigger.children[1], label, 'Live date stays in the original label owner.');
      for (const icon of trigger.querySelectorAll('svg')) {
        assert.equal(icon.getAttribute('aria-hidden'), 'true'); assert.equal(icon.getAttribute('focusable'), 'false');
      }
      assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
      assert(d.getElementById(trigger.getAttribute('aria-controls')));
      trigger.focus(); assert.equal(d.activeElement, trigger);
    }
  } finally { page.window.close(); }
}

// Reproduce the actual inherited coach span rules, rather than a separate
// date fixture that misses the outer live label's nowrap cascade.
const cascade = new JSDOM('<div class="availability-week-row"><h4 class="date-navigation-heading coach-schedule-week-range booking-week-title"><button class="date-navigation-title"><span class="date-navigation-label"><span>2035年1月1日</span>—<span>1月7日</span></span></button></h4></div>');
try {
  const d = cascade.window.document, style = d.createElement('style');
  const calendarRule = fs.readFileSync('css/calendar.css', 'utf8').match(/\.coach-schedule-week-range span \{[^}]+\}/)[0];
  const bookingRule = fs.readFileSync('css/coach-profile.css', 'utf8').match(/\.bookings-panel \.booking-week-title \.date-navigation-label > span \{[^}]+\}/)[0];
  d.body.classList.add('bookings-panel');
  style.textContent = calendarRule + bookingRule + fs.readFileSync('css/date-navigation.css', 'utf8'); d.head.append(style);
  const label = d.querySelector('.date-navigation-label');
  assert.equal(cascade.window.getComputedStyle(label).whiteSpace, 'normal', 'The live label must override the broad coach nowrap rule.');
  for (const part of label.querySelectorAll('span')) {
    assert.equal(cascade.window.getComputedStyle(part).whiteSpace, 'normal');
    assert.equal(cascade.window.getComputedStyle(part).maxWidth, '100%', 'A single date may also wrap when the available track is narrower than that date.');
  }
  assert.equal(cascade.window.getComputedStyle(d.querySelector('.availability-week-row')).minWidth, '0px', 'The date row cannot impose its intrinsic nowrap minimum on the panel grid track.');
} finally { cascade.window.close(); }

const page = await freshStudentExperience();
try {
  const { doc, w, api } = page;
  const facts = JSON.stringify(page.store.readWorkspace()), posts = page.posts.length;
  for (const [panel, id] of [['studentBookPanel', 'studentDateTrigger'], ['studentBookingsPanel', 'studentHistoryDateTrigger']]) {
    doc.querySelector(`[data-student-panel="${panel}"]`).click();
    const trigger = doc.getElementById(id), popup = doc.getElementById(trigger.getAttribute('aria-controls'));
    const chevron = trigger.querySelector('.date-navigation-chevron');
    const title = trigger.querySelector('.date-navigation-label').textContent;
    assert(title.match(/2035/), 'The actual entry projects the real fixture date.');
    chevron.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert(!popup.hidden, 'The final disclosure shares the real title button action.');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    popup.querySelector('[data-date="2035-01-08"]').click();
    assert.equal(trigger.querySelector('.date-navigation-label').textContent, title, 'Temporary choice does not replace the visible date.');
    popup.querySelector('[data-date-action="cancel"]').click();
    assert(popup.hidden); assert.equal(doc.activeElement, trigger);
    assert.equal(trigger.querySelector('.date-navigation-label').textContent, title);
    api.renderStudentPage();
    assert.equal(trigger.querySelector('.date-navigation-chevron'), chevron, 'Ordinary render retains the persistent disclosure, without duplication.');
    trigger.click(); doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(popup.hidden); assert.equal(doc.activeElement, trigger);
  }
  assert.equal(JSON.stringify(page.store.readWorkspace()), facts);
  assert.equal(page.posts.length, posts, 'Opening/cancelling/escaping is not a business command.');
} finally { page.close(); }
console.log('Followup B date titles PASS: four original native controls, accessible decorative chevrons, real student disclosure action/cancel/Escape/focus, live date persistence, zero business writes. CSS geometry requires independent browser.');
