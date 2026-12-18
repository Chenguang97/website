import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
const p = await page();
try {
  const { api, d, w } = p;
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  api.plannerRender.resetSchedulingSettingsEditor();
  const config = d.getElementById('coachSchedulerConfig');
  assert.equal(config.querySelectorAll('[data-config]').length, 2);
  assert.equal(config.querySelectorAll('[data-lunch="mode"]').length, 3);
  const gap = config.querySelector('[data-config="sameRinkGap"]');
  gap.focus(); gap.value = '17';
  const state = JSON.stringify(api.owner.readScheduleState());
  api.plannerRender.renderWorkTimetable();
  assert.strictEqual(config.querySelector('[data-config="sameRinkGap"]'), gap);
  assert.strictEqual(d.activeElement, gap);
  assert.equal(gap.value, '17', 'Background rendering preserves uncommitted native values');
  assert.equal(JSON.stringify(api.owner.readScheduleState()), state, 'Presentation must not save');
  const routes = [...config.querySelectorAll('[data-travel-direction]')];
  for (const row of routes) {
    const input = row.querySelector('input'); input.value = '';
    api.plannerRender.renderWorkTimetable();
    assert.strictEqual(config.querySelector(`[data-from="${row.dataset.from}"][data-to="${row.dataset.to}"] input`), input);
    assert.equal(input.value, '', 'Keyed route editor preserves blank native input');
  }
  const field = d.getElementById('calendarWeekStart'); field.value = '2035-01-08'; field.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(d.querySelectorAll('#dropdownOpenSlots [data-work-day]').length, 7);
  const preview = { basis: api.scope.optimizationPreviewBasis(), scope: { start: '2035-01-08', end: '2035-01-08' }, days: [{ date: '2035-01-08', feasible: true, open: [{start:'13:07',end:'14:13',location:'Zoom'}], blocks: [], input: { config: { locations: [{ name:'Zoom',windows:[{}] }] } } }] };
  api.owner.setPlanningPreviewDraft(preview);
  api.plannerRender.renderWorkTimetable();
  const previewRoot = d.getElementById('coachSchedulePreview');
  assert.equal(previewRoot.querySelector('[data-preview-field="start"]').value, '13:07');
  assert.equal(previewRoot.querySelector('[data-apply-schedule]').disabled, false);
  api.owner.setPlanningPreviewDraft({ ...preview, days: [{...preview.days[0], open:[{start:'13:09',end:'14:13',location:'Zoom'}]}] });
  api.plannerRender.renderWorkTimetable();
  assert.equal(previewRoot.querySelector('[data-preview-field="start"]').value, '13:09', 'Owner preview changes reset editor exactly, not stale defaultValue');
  api.owner.setPlanningPreviewDraft({ ...preview, basis: 'obsolete' }); api.plannerRender.renderWorkTimetable();
  assert.equal(previewRoot.querySelector('[data-apply-schedule]').disabled, true);
  assert.equal(previewRoot.querySelector('fieldset').disabled, true);
  api.owner.setPlanningPreviewDraft(null); api.plannerRender.renderWorkTimetable();
  assert.equal(previewRoot.children.length, 0); assert.equal(previewRoot.hidden, true);
  const planningDate = '2035-01-01';
  api.owner.fixture.installDraftSlots([...api.owner.readScheduleState().slots,
    {id:'rebind-route-a',coachId:'coach1',date:planningDate,start:'09:00',end:'10:00',location:'A',booked:false},
    {id:'rebind-route-b',coachId:'coach1',date:planningDate,start:'11:00',end:'12:00',location:'B',booked:false}]);
  const ownerConfig = JSON.parse(JSON.stringify(api.owner.getSchedulingConfig()));
  ownerConfig.rests = [{days:[0,2],start:'15:00',end:'15:30'}];
  api.owner.setSchedulingConfig('coach1', ownerConfig);
  api.plannerRender.resetSchedulingSettingsEditor();
  assert(config.querySelector('[data-travel-minutes]'), 'Remount preservation includes a real route, not an empty list');
  assert(config.querySelector('[data-rest] input'), 'Remount preservation includes rest editors');
  const pending = [...config.querySelectorAll('input,select,textarea')];
  for (const input of pending) {
    if (input.type === 'radio' || input.type === 'checkbox') continue;
    input.value = input.type === 'time' ? '13:17' : input.hasAttribute('data-travel-minutes') ? '' : '17';
  }
  const values = pending.map(input => [input.value, input.checked]);
  const focused = config.querySelector('[data-config="sameRinkGap"]'); focused.focus();
  const before = JSON.stringify(api.owner.readScheduleState());
  api.app.initializeCoachApp().destroy(); api.app.initializeCoachApp();
  assert.deepEqual([...config.querySelectorAll('input,select,textarea')], pending, 'Controller rebind retains native editor nodes rather than snapshotting values');
  assert.deepEqual(pending.map(input => [input.value, input.checked]), values);
  assert.equal(d.activeElement, focused, 'Rebind preserves focused editor');
  assert.equal(JSON.stringify(api.owner.readScheduleState()), before, 'Rebind cannot collect or persist native pending fields');
  api.plannerRender.resetSchedulingSettingsEditor();
  assert.notStrictEqual(config.querySelector('[data-config="sameRinkGap"]'), focused, 'Explicit reset still replaces editors from owner');
  assert.equal(config.querySelectorAll('[data-config]').length, 2);
  assert.deepEqual(p.errors, []);
  console.log('React availability PASS: actual role settings/overview, native editor+focus identity, blank route values, read-only renders and destroy/reentry.');
} finally { p.dom.window.close(); }
