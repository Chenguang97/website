import assert from 'node:assert/strict';
import fs from 'node:fs';
import { page } from './coach-editor-support/page.mjs';
import { date } from './product-domain-support/fixture.mjs';
import { answerConfirmDialog } from './fixtures/confirm-dialog.mjs';
const html = fs.readFileSync('coach/index.html', 'utf8');
for (const text of ['仅优化尚未开始的安排，不改变每周基础规则。', '每周开放时间是基础安排。优化仅修改', 'selectedDateMeta', 'coachBookingContentNote']) assert(!html.includes(text), `Retired explanation: ${text}`);
// Removal is scoped: real field units, decision constraints and feedback mounts survive.
for (const id of ['coachSaveError', 'formMessage', 'availabilitySaveMessage', 'coachEditingRangeError', 'coachWorkTimeMessage', 'blockDialogMessage', 'coachRequestConflict', 'coachCalendarDeleteImpact']) assert(html.includes(`id="${id}"`), `Required feedback: ${id}`);
// Requirement4 retired the blocking switch UI and duplicate mode explanation,
// not the shared error/dirty/save feedback that real edits still need.
for (const id of ['coachArrangementGuard', 'coachArrangementMessage', 'saveCoachArrangementDraft', 'discardCoachArrangementDraft', 'applyCoachArrangementMode', 'cancelCoachArrangementMode']) {
  assert(!html.includes(`id="${id}"`), `Retired arrangement feedback/control: ${id}`);
}
assert(!html.includes('安排方式已成为草稿，仍需保存发布。'));
for (const text of ['价格（美元）', '时长（分钟）', '开始日期', '已有预约的时间、地点和价格不变']) assert(html.includes(text), `Decision information: ${text}`);
let requestId;
const p = await page({ configure(backend) {
  backend.command('s1', 'book', { slotId: 'open1', start: '09:00', lessonId: 'l30', location: 'A' });
  requestId = backend.command('s1', 'create-request', { coachId: 'coach1', proposal: { date, start: '14:00', end: '14:30', location: 'A', lessonId: 'l30', price: 60 } }).result.requestId;
} });
const { api, d, w } = p;
const node = id => d.getElementById(id);
try {
  const before = JSON.stringify(api.owner.readScheduleState());
  const commandCount = p.commands.length;
  for (const panel of ['profilePanel', 'bookingsPanel', 'availabilityPanel']) d.querySelector(`[data-coach-panel="${panel}"]`).click();
  api.planner.openSchedulingSettings();
  const settings = node('coachSchedulerConfig');
  assert(!settings.textContent.includes('自动列出路线'));
  assert(settings.textContent.includes('地图未配置，请核对并填写通勤时间'));
  assert(settings.textContent.includes('Zoom 无通勤'));
  assert.equal(JSON.stringify(api.owner.readScheduleState()), before, 'Opening settings and panels does not edit schedule');
  const originalBookings = JSON.stringify(api.owner.readScheduleState().slots.filter(slot => slot.booked));
  const originalPublished = JSON.stringify(api.owner.readScheduleState().publishedSlots);
  const flexible = settings.querySelector('[data-lunch="mode"][value="flexible"]');
  flexible.checked = true; flexible.dispatchEvent(new w.Event('change', { bubbles: true }));
  const lunchNote = settings.querySelector('[data-lunch-note]');
  assert.equal(lunchNote.hidden, false); assert.equal(lunchNote.textContent, '午休需连续，通勤不计入午休。');
  const none = settings.querySelector('[data-lunch="mode"][value="none"]');
  none.checked = true; none.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(lunchNote.hidden, true);
  // Explicit settings changes may update drafts; rendering must remain read-only.
  const afterSettings = JSON.stringify(api.owner.readScheduleState());
  for (let i = 0; i < 2; i++) api.plannerRender.renderWorkTimetable();
  assert.equal(JSON.stringify(api.owner.readScheduleState()), afterSettings);
  assert.equal(JSON.stringify(api.owner.readScheduleState().slots.filter(slot => slot.booked)), originalBookings);
  assert.equal(JSON.stringify(api.owner.readScheduleState().publishedSlots), originalPublished);
  assert.equal(p.commands.length, commandCount);
  api.requests.openCoachRequestWorkspace(requestId);
  assert(node('coachRequestSummary').textContent.includes('尚未形成预约'));
  api.requests.sendCoachRequestReply(); assert.equal(node('coachRequestMessage').textContent, '请输入回复内容。');
  node('coachRequestReply').value = '确认细节';
  await api.requests.sendCoachRequestReply();
  assert.equal(node('coachRequestMessage').textContent, '回复已保存，未发送外部通知。');
  assert.equal(node('coachRequestReply').value, '');
  api.requests.openCoachRequestProposal();
  node('coachRequestLocation').value = 'unsaved location';
  api.requests.cancelCoachRequestProposal();
  assert.equal(node('coachRequestProposalFields').hidden, true);
  assert.equal(node('coachRequestLocation').value, 'A');
  const requestBefore = JSON.stringify(api.owner.readScheduleState());
  const ending = api.requests.endCurrentCoachRequest();
  const prompt = answerConfirmDialog(d, 'cancel'); await ending;
  assert(prompt.includes('对话记录会保留') && prompt.includes('已有预约不受影响')); assert.equal(JSON.stringify(api.owner.readScheduleState()), requestBefore);
  d.querySelector('[data-coach-panel="profilePanel"]').click();
  node('coachBio').value = '保留草稿'; node('coachBio').dispatchEvent(new w.Event('input', { bubbles: true }));
  p.reject(); await api.profile.saveCoachProfile({ preventDefault() {} });
  assert.equal(node('coachSaveError').hidden, false);
  assert.equal(node('coachBio').value, '保留草稿');
  assert.equal(api.owner.readProfileState('coach1').dirty, true);
  // Shared availability feedback remains live after the mode guard exits.
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const beforeFeedback = JSON.stringify(api.owner.readScheduleState());
  const from = node('coachPlannerFrom'), originalFrom = from.value;
  from.value = ''; from.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(node('coachEditingRangeError').hidden, false);
  assert.match(node('coachEditingRangeError').textContent, /日期/);
  assert.equal(JSON.stringify(api.owner.readScheduleState()), beforeFeedback, 'Invalid range feedback cannot write a draft');
  from.value = originalFrom;
  api.owner.addAvailabilityBlocks([{ id: 'feedback-only', coachId: 'coach1', date, start: '20:00', end: '20:30', reason: 'feedback test' }]);
  api.render.renderCoachPage();
  assert.equal(node('availabilitySaveMessage').textContent, '有未保存修改');
  assert.equal(node('formMessage').getAttribute('role'), 'status');
  api.owner.cancelAvailabilityDraft(); api.render.renderCoachPage();
  await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty, false);
  assert.equal(node('availabilitySaveMessage').textContent, '没有未保存修改');
  assert.equal(JSON.stringify(api.owner.readScheduleState().slots.filter(slot => slot.booked)), originalBookings);
  assert.deepEqual(p.errors, []);
  console.log('Coach copy audit PASS: removed only redundant notes; units/range/save mounts retained, retired mode guard absent, real dirty/error/saved feedback; all panels render; native lunch/route constraints; rendering read-only; request reply result, proposal cancel, declined end; failed profile save keeps draft. Mock transport/jsdom only.');
} finally { api.app.initializeCoachApp().destroy(); p.dom.window.close(); }
