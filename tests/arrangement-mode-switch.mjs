import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { initializeArrangementTooltips } from '../js/coach/availability/arrangement-tooltips.js';

// R-001: a pressed arrangement option dismisses its explanation, and hover
// events caused by the re-render under a still pointer cannot revive it.
const dom = new JSDOM(fs.readFileSync('coach/index.html', 'utf8'), { pretendToBeVisual: true });
const w = dom.window, d = w.document, root = d.getElementById('coachArrangementMode');
const inputs = [...root.querySelectorAll('input')], labels = inputs.map(n => n.closest('label')), tips = [...root.querySelectorAll('[role="tooltip"]')];
const visible = () => tips.filter(t => !t.hidden);
const point = (type, target, relatedTarget = null) => target.dispatchEvent(new w.MouseEvent(type, { bubbles: true, relatedTarget }));
const controller = initializeArrangementTooltips(root);
try {
  point('pointerover', labels[0], d.body);
  assert.deepEqual(visible(), [tips[0]], 'hover explains the option');
  for (let i = 0; i < 10; i++) {
    const n = i % 2;
    point('pointerover', labels[n], labels[1 - n]);
    point('pointerdown', inputs[n]); labels[n].click();
    assert.equal(visible().length, 0, 'press hides the explanation at once');
    // Layout shift after the switch: synthetic hover over either option.
    point('pointerover', labels[1 - n], labels[n]);
    point('pointerover', labels[n], d.body);
    assert.equal(visible().length, 0, 'no explanation revives while the pointer stays in the group');
  }
  point('pointerout', labels[1], d.body);
  point('pointerover', labels[1], d.body);
  assert.deepEqual(visible(), [tips[1]], 'leaving and re-entering explains again');
  console.log('arrangement-mode-switch PASS: press dismisses the tooltip immediately, 10 alternating clicks with re-render hover never revive it, leave/re-enter restores hover help.');
} finally { controller.destroy(); dom.window.close(); }

// Full coach app: the dot changes synchronously, the calendar renders after
// the next frame, and rapid clicks coalesce into one render of the final mode.
{
  const { build } = await import('./fixtures/owner-build.mjs');
  const { installStaticServiceTransport } = await import('./fixtures/static-service.mjs');
  const code = (await build({ stdin: { resolveDir: process.cwd(), contents: `export { ready } from './js/coach-entry.js'; export { readCoachAvailabilityScope } from './js/core/state.js'; export { renderCoachPage } from './js/coach/render.js';` },
    bundle: true, write: false, format: 'iife', globalName: 'modeSwitch' })).outputFiles[0].text;
  const app = new JSDOM(fs.readFileSync('coach/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
    url: 'https://mode-switch.test/coach/', runScripts: 'outside-only', pretendToBeVisual: true,
    beforeParse(w) {
      const D = w.Date; w.Date = class extends D { constructor(...args) { super(...(args.length ? args : ['2035-01-01T15:00:00Z'])); } };
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    } });
  try {
    const w = app.window, d = w.document;
    installStaticServiceTransport(w); w.eval(code); await w.modeSwitch.ready;
    const api = w.modeSwitch;
    d.querySelector('[data-coach-panel="availabilityPanel"]').click(); api.renderCoachPage();
    const weekly = d.getElementById('coachArrangementWeekly'), free = d.getElementById('coachArrangementFree');
    const cell = d.querySelector('#dragCalendar .calendar-cell');
    const renders = [];
    const observer = new w.MutationObserver(records => renders.push(...records));
    observer.observe(cell, { attributes: true, attributeFilter: ['aria-label'] });
    const frame = () => new Promise(resolve => w.requestAnimationFrame(() => setTimeout(resolve, 5)));
    const flush = () => new Promise(resolve => setTimeout(resolve, 0)).then(() => observer.takeRecords().forEach(record => renders.push(record)));
    free.click();
    assert.equal(free.checked, true, 'dot changes synchronously');
    assert.equal(api.readCoachAvailabilityScope('maya').mode, 'dates', 'owner mode switches synchronously');
    await flush();
    assert.equal(renders.length, 0, 'calendar render waits for the next frame');
    await frame(); await flush();
    assert.equal(renders.length, 1, 'calendar renders once after the frame');
    renders.length = 0;
    for (let i = 0; i < 9; i++) (i % 2 ? free : weekly).click();
    assert.equal(weekly.checked, true); assert.equal(api.readCoachAvailabilityScope('maya').mode, 'weekly');
    await frame(); await frame(); await flush();
    assert.equal(renders.length, 1, 'rapid clicks coalesce into a single render');
    assert.equal(weekly.checked, true); assert.equal(api.readCoachAvailabilityScope('maya').mode, 'weekly', 'final state is consistent');
    observer.disconnect();
    console.log('arrangement-mode-switch app PASS: synchronous dot/owner switch, calendar render deferred to the next frame, 9 rapid clicks coalesce into one render of the final mode.');
  } finally { app.window.close(); }
}
