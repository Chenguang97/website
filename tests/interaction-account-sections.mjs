import assert from 'node:assert/strict';
import { freshStudentExperience, setup, waitFor } from './fixtures/student-experience.mjs';
for (const legacy of ['adult', 'minor']) {
  const b = setup({ studentProfiles: { s1: { version: 1, participantKind: legacy, contact: { phone: 'old', name: 'Legacy', preferredChannel: 'sms' }, guardian: { name: 'Guardian', phone: '555' }, notifications: { bookingReminder: true }, safetyNote: 'PRIVATE', unknown: { keep: true } } } });
  const p = await freshStudentExperience({ fixture: b, outcomes: ['hold'] });
  try {
    const { $, w, doc, api } = p, form = $('#studentAccountForm');
    const section = key => form.querySelector(`[data-account-section="${key}"]`);
    const choose = key => { form.querySelector(`[data-account-link="${key}"]`).click(); if (section(key).dataset.editing !== 'true') section(key).querySelector('[data-section-edit]').click(); };
    const submit = key => form.dispatchEvent(new w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: section(key).querySelector('[data-section-save]') }));
    const phone = $('#studentAccountPhone'), goal = $('#studentSkatingGoal'), age = $('#studentParticipantKind');
    assert.equal(form.querySelectorAll('[data-account-section][data-editing="true"]').length, 0); assert.equal(form.querySelectorAll('[data-account-section]:not([hidden])').length, 1);
    assert.equal(age.value, legacy === 'minor' ? 'kids-teens' : 'adults');
    assert.deepEqual([...age.options].map(option => [option.value, option.textContent]), [['', '请选择'], ['kids-teens', 'Kids / Teens'], ['adults', 'Adults']]);
    phone.dispatchEvent(new w.CompositionEvent('compositionstart', { bubbles: true }));
    phone.value = '480-555-0101'; phone.setSelectionRange(2, 5); // deliberately no event
    choose('skating'); goal.value = 'jumps'; goal.dispatchEvent(new w.Event('change', { bubbles: true }));
    age.value = legacy === 'minor' ? 'adults' : 'kids-teens'; age.dispatchEvent(new w.Event('change', { bubbles: true }));
    choose('preferences'); choose('basic'); assert.strictEqual($('#studentAccountPhone'), phone); assert.equal(phone.value, '480-555-0101'); assert.equal(phone.selectionEnd, 5); phone.dispatchEvent(new w.CompositionEvent('compositionend', { bubbles: true }));
    assert.equal(p.posts.length, 0); choose('preferences');
    submit('basic');
    assert.equal(p.posts.length, 1);
    const patch = JSON.parse(JSON.stringify(p.posts[0].command.payload.patch));
    assert.deepEqual(patch, { contact: { phone: '480-555-0101' } }, 'Saving personal details must not submit the skating draft.');
    phone.value = 'later-native'; p.release();
    await waitFor(() => !api.studentCommands.read().busy, 'Save must settle.');
    assert.equal(phone.value, 'later-native', 'Late ACK preserves later native input without an input event.');
    assert.equal(section('preferences').dataset.editing, 'true');
    submit('skating'); await waitFor(() => p.posts.length === 2 && !api.studentCommands.read().busy, 'Skating section save must settle.');
    assert.deepEqual(JSON.parse(JSON.stringify(p.posts[1].command.payload.patch)), { ageCategory: legacy === 'minor' ? 'adults' : 'kids-teens', skating: { goal: 'jumps' } });
    choose('basic');
    const saved = b.store.readWorkspace().data.studentProfiles.s1;
    assert.equal(saved.participantKind, legacy); assert.equal(saved.contact.name, 'Legacy'); assert.equal(saved.contact.preferredChannel, 'sms'); assert.equal(saved.safetyNote, 'PRIVATE'); assert.equal(saved.notifications.bookingReminder, true);
    assert.equal($('#studentAccountName').value, 'One'); assert.equal($('#studentAccountEmail').value, 'one@test.local');
    const control = api.initializeStudentApp(); control.destroy(); api.initializeStudentApp();
    choose('skating'); assert.equal(age.value, saved.ageCategory); choose('basic'); assert.equal(phone.value, 'later-native');
    const link = form.querySelector('[data-account-link="skating"]'); link.focus(); link.click();
    assert.equal(doc.activeElement, link, 'Section switch retains keyboard focus on the navigation button.'); assert(!section('skating').hidden);
    const preferencesLink=form.querySelector('[data-account-link="preferences"]'); preferencesLink.focus(); preferencesLink.click(); assert.equal(doc.activeElement, preferencesLink); assert(!section('preferences').hidden);
    assert.equal(form.querySelectorAll('[data-section-edit]').length, 3, 'Remount owns exactly one editor per section.');
    assert.equal(form.querySelectorAll('[data-account-tab],.account-section-liquid').length, 0);

  } finally { p.close(); }
  const reload = await freshStudentExperience({ fixture: b });
  try { assert.equal(reload.$('#studentParticipantKind').value, b.store.readWorkspace().data.studentProfiles.s1.ageCategory); assert.equal(reload.posts.length, 0); }
  finally { reload.close(); }
}
{
  const b = setup({ studentProfiles: { s1: { version: 1, participantKind: 'adult', unknown: { keep: true } } } });
  const p = await freshStudentExperience({ fixture: b, outcomes: ['409'] });
  try {
    const { $, w, api } = p, form = $('#studentAccountForm'), age = $('#studentParticipantKind');
    form.querySelector('[data-account-section="skating"] [data-section-edit]').click(); age.value = 'kids-teens'; age.dispatchEvent(new w.Event('change', { bubbles: true }));
    form.querySelector('[data-account-link="preferences"]').click(); form.dispatchEvent(new w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: form.querySelector('[data-section-save="skating"]') }));
    await waitFor(() => p.posts.length === 1 && !api.studentCommands.read().busy, 'Rejected save must settle.');
    assert.equal(b.store.readWorkspace().data.studentProfiles.s1.ageCategory, undefined); assert.equal(age.value, 'kids-teens');
    assert.equal(form.querySelector('[data-account-section="skating"]').dataset.editing, 'true');
    await api.studentCommands.refresh(); assert.equal(age.value, 'kids-teens');
    form.dispatchEvent(new w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: form.querySelector('[data-section-save="skating"]') }));
    await waitFor(() => p.posts.length === 2 && !api.studentCommands.read().busy, 'Explicit retry must settle.');
    assert.equal(b.store.readWorkspace().data.studentProfiles.s1.ageCategory, 'kids-teens'); assert.deepEqual(b.store.readWorkspace().data.studentProfiles.s1.unknown, { keep: true });
  } finally { p.close(); }
}
{
  const p = await freshStudentExperience({ fixture: setup({ studentProfiles: { s1: { version: 1, participantKind: 'minor' } } }) });
  try {
    const { $, w, doc } = p, form = $('#studentAccountForm');
    form.querySelector('[data-account-link="preferences"]').click();
    form.dispatchEvent(new w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: form.querySelector('[data-section-save="basic"]') }));
    assert.equal(form.querySelector('[data-account-section="basic"]').dataset.editing, 'true');
    assert.equal(doc.activeElement.id, 'studentGuardianName'); assert.equal(p.posts.length, 0);
    assert.equal($('#studentGuardianName').required, true);
    $('#studentParticipantKind').value = 'adults'; $('#studentParticipantKind').dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal($('#studentGuardianName').required, true, 'Choosing an age preference does not change saved legal/guardian rules.');
  } finally { p.close(); }
}
console.log('Interaction student account sections PASS: one draft/scoped submissions, raw+IME/autofill preservation, both legacy age mappings, keyboard, first-invalid section/focus, remount and one section controller. Mock transport/jsdom.');
