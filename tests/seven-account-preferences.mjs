import assert from 'node:assert/strict';
import fs from 'node:fs';
import { freshStudentExperience, setup, waitFor } from './fixtures/student-experience.mjs';

const notifications = { bookingReminder: true, bookingChanges: true, waitlist: false, marketing: true, unknown: { keep: 'history' } };
function fixture() {
  const backend = setup({ studentProfiles: { s1: { version: 3, contact: { name: 'Legacy private name', phone: 'original', preferredChannel: 'sms', unknown: { keep: true } }, notifications, skating: { goal: 'basics', longTermNote: 'Existing note' }, safetyNote: 'Private safety note', unknown: { keep: [1] } } } });
  backend.command('s1', 'book', { slotId: 'open1', lessonId: 'l30', start: '09:00', location: 'A' });
  backend.command('c1', 'cancel-booking', { bookingId: backend.store.readWorkspace().data.slots.find(row => row.booked).id });
  return backend;
}
for (const outcome of ['hold', '409']) {
  const backend = fixture();
  const page = await freshStudentExperience({ fixture: backend, outcomes: [outcome] });
  try {
    const { $, doc, w, api } = page;
    const before = backend.store.readWorkspace(), users = JSON.stringify(backend.store.listUsers());
    const slots = JSON.stringify(before.data.slots);
    const packet = backend.service.bootstrap(backend.store.findUserById('s1'));
    assert.equal(packet.capabilities.notifications, false); assert.equal(packet.capabilities.emailDelivery, false); assert.equal(packet.capabilities.waitlist, true);
    assert(before.data.slots.some(row => row.notifications?.some(event => event.channel === 'service-event' && event.externalDelivery === false)), 'Real in-app cancellation event remains present.');
    const section = $('#studentNotificationPreferences'); assert(section.hidden);
    const style = doc.createElement('style'); style.textContent = fs.readFileSync('css/student-product.css', 'utf8'); doc.head.append(style);
    assert.equal(w.getComputedStyle(section).display, 'none', 'Existing stylesheet must honor hidden notification controls.');
    assert.deepEqual([...$('#studentParticipantKind').options].map(option => option.value), ['', 'kids-teens', 'adults']);
    assert.deepEqual([...$('#studentSkatingGoal').options].map(option => option.value), ['', 'basics', 'jumps', 'spins', 'dance', 'competition']);
    const notify = [...section.querySelectorAll('input')]; assert.equal(notify.length, 4);
    for (const input of notify) {
      assert(input.disabled); assert.equal(input.checked, notifications[input.dataset.studentProfile.split('.')[1]]);
      input.checked = !input.checked; input.dispatchEvent(new w.Event('input', { bubbles: true }));
    }
    const channel = $('#studentAccountChannel'); assert(channel.disabled); assert(channel.closest('label').hidden); assert.equal(w.getComputedStyle(channel.closest('label')).display, 'none'); assert.equal(channel.value, 'sms');
    channel.value = 'email'; channel.dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal($('#studentAccountForm').dataset.dirty, 'false', 'Unavailable controls cannot create an edit or a submission.');
    assert.equal(page.posts.length, 0);
    assert.equal($('#studentAccountName').tagName, 'OUTPUT'); assert.equal($('#studentAccountName').value, 'One');
    assert.equal($('#studentAccountEmail').tagName, 'OUTPUT'); assert.equal($('#studentAccountEmail').value, 'one@test.local');
    assert.equal($('#studentLongTermNote').value, 'Existing note'); assert.equal($('#studentSafetyNote').value, 'Private safety note');
    const phone = $('#studentAccountPhone'); phone.value = '555-1234'; phone.dispatchEvent(new w.Event('input', { bubbles: true }));
    const form = $('#studentAccountForm'); form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => page.posts.length === 1, 'Editable phone must submit normally.');
    assert.deepEqual(JSON.parse(JSON.stringify(page.posts[0].command.payload.patch)), { contact: { phone: '555-1234' } });
    if (outcome === 'hold') {
      phone.value = '555-later'; phone.dispatchEvent(new w.Event('input', { bubbles: true })); page.release();
      await waitFor(() => !api.studentCommands.read().busy, 'Held confirmed save must settle.');
      assert.equal(phone.value, '555-later'); assert.equal(form.dataset.dirty, 'true');
      assert.equal(backend.store.readWorkspace().data.studentProfiles.s1.contact.phone, '555-1234');
    } else {
      await waitFor(() => !api.studentCommands.read().busy, 'Rejected save must settle.');
      assert.equal(phone.value, '555-1234'); assert.equal(form.dataset.dirty, 'true');
      assert.deepEqual(backend.store.readWorkspace(), before, 'Rejected save preserves all existing data.');
      await api.studentCommands.refresh();
      assert.equal(phone.value, '555-1234', 'Refresh before retry preserves editable draft.');
    }
    form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => page.posts.length === 2 && !api.studentCommands.read().busy, 'Second explicit save/retry must settle.');
    const saved = backend.store.readWorkspace().data.studentProfiles.s1;
    assert.equal(saved.contact.phone, outcome === 'hold' ? '555-later' : '555-1234');
    assert.equal(saved.contact.name, 'Legacy private name'); assert.equal(saved.contact.preferredChannel, 'sms');
    assert.deepEqual(saved.notifications, notifications); assert.deepEqual(saved.unknown, { keep: [1] }); assert.deepEqual(saved.contact.unknown, { keep: true });
    assert.equal(saved.safetyNote, 'Private safety note'); assert.equal(saved.skating.longTermNote, 'Existing note');
    assert.equal(JSON.stringify(backend.store.listUsers()), users); assert.equal(JSON.stringify(backend.store.readWorkspace().data.slots), slots);
    assert.equal(form.dataset.dirty, 'false'); assert.equal($('#studentAccountMessage').textContent, '已保存账户资料。');
    assert(doc.getElementById('studentWaitlists'), 'Live waitlist/in-app presentation is not removed with outbound preferences.');
  } finally { page.close(); }
}
const studentHtml = fs.readFileSync('student/index.html', 'utf8');
const account = studentHtml.slice(studentHtml.indexOf('id="studentAccountForm"'), studentHtml.indexOf('</form>', studentHtml.indexOf('id="studentAccountForm"')));
for (const copy of ['学习目标', '年龄类别', '滑冰水平', '预约确认与课前提醒', '预约取消与改期通知', '候补与空余时段通知', '仅自己可见']) assert(account.includes(copy), copy);
for (const retired of ['想学的内容', '成人 / 未成年人', '当前滑冰水平', '仅保存偏好，邮件与短信通知尚未接通。', '分享范围待另行确定', '不推定年龄']) assert(!account.includes(retired), retired);
const coach = fs.readFileSync('coach/index.html', 'utf8');
assert(coach.includes('aria-label="课程时长和价格"')); assert(coach.includes('授课条件（选填）')); assert(coach.includes('aria-label="注册姓名"')); assert(coach.includes('aria-label="登录邮箱"'));
console.log('Seven account PASS: audited copy, unavailable channels hidden/disabled, saved preference/unknown/private history retained through late edits and rejected-save retry, readonly auth identity, normal phone save, unchanged booking facts and real in-app events. Actual modules + business memory/mock transport, NO TCP/browser.');
