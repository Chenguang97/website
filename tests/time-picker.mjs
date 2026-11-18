import assert from 'node:assert/strict';
import { build } from "./fixtures/owner-build.mjs";
import { JSDOM } from 'jsdom';
const bundle = (await build({ stdin: { contents: `import { initializeTimePickers } from './js/ui/time-picker.js'; window.initializeTestPicker = initializeTimePickers;`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
for (const locale of ['en-US', 'zh-CN']) {
  const dom = new JSDOM('<label>开始<input id="time" type="time" step="60" value="09:07"></label><button id="outside">其他</button>', { url: 'https://test.local', runScripts: 'dangerously', pretendToBeVisual: true });
  try {
    const w = dom.window, d = w.document;
    Object.defineProperty(w.navigator, 'languages', { value: [locale] });
    const media = new w.EventTarget(); media.matches = true;
    w.matchMedia = () => media;
    w.HTMLElement.prototype.showPopover = function () { this.dataset.testOpen = 'true'; };
    w.HTMLElement.prototype.hidePopover = function () { this.dataset.testOpen = 'false'; };
    w.eval(bundle);
    const first = w.initializeTestPicker();
    assert.equal(w.initializeTestPicker(), first, 'initialization is idempotent');
    const input = d.getElementById('time');
    const clock = d.querySelector('.time-control-button');
    const saved = JSON.stringify(w.localStorage);
    let inputs = 0, changes = 0;
    input.addEventListener('input', () => inputs++);
    input.addEventListener('change', () => changes++);
    input.focus(); input.click();
    assert.equal(d.activeElement, input, 'ordinary click opens without taking native editing focus');
    assert.ok(d.querySelector('.time-picker-popover'));
    assert.equal(input.value, '09:07');
    assert.equal(inputs + changes, 0);
    input.value = '13:19'; input.dispatchEvent(new w.Event('input'));
    let panel = d.querySelector('.time-picker-popover');
    assert.equal(panel.querySelectorAll('input')[1].value, '19', 'manual native edit syncs picker minute');
    assert.equal(panel.querySelector('input').value, locale === 'en-US' ? '1' : '13');
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(d.querySelector('.time-picker-popover'), null);
    assert.equal(d.activeElement, input);
    assert.equal(input.value, '13:19', 'dismiss does not revert hand edits');
    clock.click(); panel = d.querySelector('.time-picker-popover');
    assert.equal(d.activeElement, panel.querySelector('input'), 'clock focuses hour control');
    const fields = panel.querySelectorAll('input');
    fields[0].value = locale === 'en-US' ? '11' : '23'; fields[1].value = '58';
    if (locale === 'en-US') {
      assert.ok(panel.querySelector('.time-picker-period').textContent.includes('PM'));
    }
    let before = inputs;
    [...panel.querySelectorAll('button')].find(b => b.textContent === '取消').click();
    assert.equal(input.value, '13:19'); assert.equal(inputs, before); assert.equal(changes, 0);
    clock.click(); panel = d.querySelector('.time-picker-popover');
    panel.querySelectorAll('input')[0].value = locale === 'en-US' ? '11' : '23';
    panel.querySelectorAll('input')[1].value = '58';
    [...panel.querySelectorAll('button')].find(b => b.textContent === '应用').click();
    assert.equal(input.value, '23:58'); assert.equal(inputs, before + 1); assert.equal(changes, 1);
    assert.equal(d.activeElement, input);
    // Chrome may expose body between focusout and the destination focusin.
    // A microtask in that interval must not destroy the button before its click.
    for (const actionName of ['应用', '取消']) {
      input.value = '09:07';
      input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
      panel = d.querySelector('.time-picker-popover');
      const minute = panel.querySelectorAll('input')[1];
      minute.focus(); minute.value = '19';
      const action = [...panel.querySelectorAll('button')].find(b => b.textContent === actionName);
      const counts = [inputs, changes];
      minute.blur();
      assert.equal(d.activeElement, d.body, 'simulate the browser focus transition gap');
      minute.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true, relatedTarget: action }));
      await flush();
      assert.equal(d.querySelector('.time-picker-popover'), panel, 'internal focusout must keep the button alive through the microtask checkpoint');
      action.focus(); await flush();
      assert.equal(d.activeElement, action, 'Tab/click destination inside picker stays focused');
      action.click();
      assert.equal(input.value, actionName === '应用' ? '09:19' : '09:07');
      assert.equal(inputs, counts[0] + (actionName === '应用' ? 1 : 0));
      assert.equal(changes, counts[1] + (actionName === '应用' ? 1 : 0));
      assert.equal(d.activeElement, input, 'apply/cancel restores the native input');
    }
    clock.click();
    d.getElementById('outside').focus();
    assert.equal(d.querySelector('.time-picker-popover'), null);
    assert.equal(d.activeElement, d.getElementById('outside'), 'external focus must stay external');
    // Midnight/noon use the locale's period while the original value stays HH:mm.
    for (const [h, expected, pm] of [[0, '00:03', false], [12, '12:03', true]]) {
      input.value = `${String(h).padStart(2, '0')}:03`;
      clock.click(); panel = d.querySelector('.time-picker-popover');
      assert.equal(panel.querySelector('input').value, locale === 'en-US' ? '12' : String(h));
      if (locale === 'en-US') assert.equal(panel.querySelector('.time-picker-period').value, pm ? '1' : '0');
      [...panel.querySelectorAll('button')].find(b => b.textContent === '应用').click();
      assert.equal(input.value, expected);
    }
    input.value = '23:58';
    // Invalid numbers and native min/step must never be applied.
    input.min = '10:00'; input.step = '300';
    clock.click(); panel = d.querySelector('.time-picker-popover');
    panel.querySelectorAll('input')[0].value = '9'; panel.querySelectorAll('input')[1].value = '7';
    [...panel.querySelectorAll('button')].find(b => b.textContent === '应用').click();
    assert.equal(input.value, '23:58'); assert.ok(panel.querySelector('[role="status"]').textContent);
    d.getElementById('outside').click(); assert.equal(d.querySelector('.time-picker-popover'), null);
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    assert.ok(d.querySelector('.time-picker-popover'));
    d.getElementById('outside').focus(); await flush();
    assert.equal(d.querySelector('.time-picker-popover'), null, 'tab/focus leaving closes nonmodal picker');
    input.type = 'text'; input.value = '24:00'; await flush();
    assert.equal(clock.hidden, true); input.click(); assert.equal(d.querySelector('.time-picker-popover'), null);
    assert.equal(input.value, '24:00');
    input.type = 'time'; input.value = '09:07'; await flush(); assert.equal(clock.hidden, false);
    const dynamic = d.createElement('input'); dynamic.type = 'time';
    dynamic.setAttribute('aria-label', '动态结束'); d.body.append(dynamic); await flush();
    assert.equal(d.querySelectorAll('.time-control').length, 2);
    assert.equal(d.querySelectorAll('.time-control .time-control').length, 0);
    dynamic.click(); assert.ok(d.querySelector('.time-picker-popover'));
    dynamic.parentElement.remove(); await flush(); assert.equal(d.querySelector('.time-picker-popover'), null);
    input.disabled = true; await flush(); assert.equal(clock.hidden, true);
    input.disabled = false; await flush(); input.readOnly = true; await flush(); assert.equal(clock.hidden, true);
    input.readOnly = false; await flush();
    const fieldset = d.createElement('fieldset'); input.parentElement.before(fieldset); fieldset.append(input.parentElement);
    fieldset.disabled = true; await flush(); assert.equal(clock.hidden, true, 'fieldset disabled also falls back');
    fieldset.disabled = false; await flush();

    media.matches = false; media.dispatchEvent(new w.Event('change'));
    assert.equal(clock.hidden, true); assert.equal(input.parentElement.classList.contains('is-enhanced'), false);
    input.click(); assert.equal(d.querySelector('.time-picker-popover'), null, 'coarse/mobile uses native');
    assert.equal(JSON.stringify(w.localStorage), saved);
    console.log(`Time picker ${locale} PASS: click/clock, edit sync, cancel/Esc/focus exit, apply events/minutes, constraints, dynamic rendering, 24:00/disabled/readonly/coarse fallback, no storage writes.`);
  } finally { dom.window.close(); }
}
for (const api of [false, true]) {
  const dom = new JSDOM('<input type="time" value="09:07">', { runScripts: 'dangerously' });
  const w = dom.window;
  if (api) w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.eval(bundle);
  const fallback = w.initializeTestPicker(); assert.equal(w.initializeTestPicker(), fallback);
  fallback.destroy();
  const reinitialized = w.initializeTestPicker(); assert.notEqual(reinitialized, fallback);
  fallback.destroy(); assert.equal(w.initializeTestPicker(), reinitialized); reinitialized.destroy();
  assert.equal(w.document.querySelector('.time-control'), null, 'missing enhancement APIs leaves native DOM intact');
  dom.window.close();
}
console.log('No API fallback PASS. Native rendering/popover positioning requires coordinator browser verification.');
