import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
const p = await page();
try {
  const { api, d, w } = p;
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  api.plannerRender.resetSchedulingSettingsEditor();
  const input = d.querySelector('[data-config="onlinePreparationMinutes"]');
  const message = d.getElementById('coachSchedulerMessage');
  const change = value => { input.value = value; input.dispatchEvent(new w.Event('change', { bubbles: true })); };
  change('0'); // Normalize settings through the real existing controller first.
  const before = api.owner.readScheduleState();
  for (let repeat = 0; repeat < 3; repeat++) {
    message.textContent = `route-${repeat}`; message.style.color = 'rgb(123, 40, 50)';
    const invalidBefore = api.owner.readScheduleState();
    change('-1'); assert.match(message.textContent, /不小于 0 的整数/);
    assert.strictEqual(api.owner.readScheduleState(), invalidBefore, 'Invalid inputs do not commit');
    message.textContent = `external-${repeat}`; message.style.color = 'rgb(40, 50, 60)';
    change('-1'); assert.match(message.textContent, /不小于 0 的整数/, 'Same virtual text must repair externally replaced DOM');
    change('0'); assert.equal(message.textContent, `external-${repeat}`);
    assert.equal(message.style.color, 'rgb(40, 50, 60)', 'Correction restores the actual independent message and style');
  }
  change('-1'); message.textContent = 'new independent error';
  change('0'); assert.equal(message.textContent, 'new independent error', 'Valid input cannot erase newer external feedback');
  const after = api.owner.readScheduleState();
  for (const key of Object.keys(before).filter(key => key !== 'revision')) assert.deepEqual(JSON.parse(JSON.stringify(after[key])), JSON.parse(JSON.stringify(before[key])), `Feedback has no effect on ${key}`);
  const focused = d.querySelector('[data-config="sameRinkGap"]'); focused.value='17'; focused.focus();
  const app=api.app.initializeCoachApp(); app.destroy(); api.app.initializeCoachApp();
  assert.strictEqual(d.querySelector('[data-config="sameRinkGap"]'),focused);
  assert.equal(focused.value,'17'); assert.strictEqual(d.activeElement,focused);
  assert.deepEqual(p.errors, []);
  console.log('Feedback PASS: repeated same invalid text repairs external DOM, restores actual latest independent error+color, valid edits preserve newer errors, owner unchanged and remount17/focus retained.');
} finally {p.dom.window.close();}
