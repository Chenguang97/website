import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { freshStudentExperience, waitFor } from './fixtures/student-experience.mjs';

const p = await page({ configure(backend) {
  const before = backend.store.readWorkspace();
  Object.assign(before.data.coachProfiles.coach1, { bio: 'Saved introduction', unknown: { retained: true } });
  backend.store.transaction(() => backend.store.writeWorkspace({ expectedRevision: before.revision, data: before.data }));
} });
try {
  const { d, w, api } = p, form = d.getElementById('coachProfileForm');
  const section = key => form.querySelector(`[data-account-section="${key}"]`);
  const edit = key => section(key).querySelector('[data-section-edit]').click();
  const save = key => api.profile.saveCoachProfile({ preventDefault() {}, submitter: section(key).querySelector('[data-section-save]') });
  assert.equal(form.querySelectorAll('[role="tab"],[data-account-tab]').length, 0);
  assert.equal(form.querySelectorAll('[data-account-section][hidden]').length, 0);
  assert.equal(section('basic').dataset.editing, 'false');
  assert.match(section('basic').querySelector('[data-section-summary]').textContent, /Saved introduction/);
  assert(form.querySelector(':scope > .account-coach-identity #previewCoachProfile'));
  assert(form.querySelector(':scope > .account-coach-identity #openCoachPhotoDialog'));
  assert(!d.getElementById('openCoachPhotoDialog').closest('.account-section-fields'), 'Avatar/preview must stay visible above the read-only introduction.');
  const before = p.backend.store.readWorkspace(), users = JSON.stringify(p.backend.store.listUsers());
  edit('basic'); edit('skating');
  const bio = d.getElementById('coachBio'), rate = d.getElementById('coachRate');
  bio.value = 'Native introduction'; rate.value = '77'; // Deliberately no events.
  let receipt = await save('basic'); assert(receipt.ok);
  assert.equal(p.commands[0].payload.profile.bio, 'Native introduction');
  assert(!Object.hasOwn(p.commands[0].payload.profile, 'rate'));
  assert.equal(rate.value, '77'); assert.equal(section('skating').dataset.editing, 'true');
  assert.equal(p.backend.store.readWorkspace().data.coachProfiles.coach1.rate, before.data.coachProfiles.coach1.rate);
  assert.equal(p.backend.store.readWorkspace().data.coachProfiles.coach1.bio, 'Native introduction');
  assert(api.profile.hasUnsavedCoachProfileChanges());
  section('skating').querySelector('[data-section-cancel]').click();
  assert.equal(rate.value, String(before.data.coachProfiles.coach1.rate));
  assert.equal(bio.value, 'Native introduction');
  edit('skating'); rate.value = '0'; receipt = await save('skating');
  assert.equal(p.commands.length, 1); assert.equal(d.activeElement, rate); assert.equal(section('skating').dataset.editing, 'true');
  rate.value = '78';
  edit('basic'); bio.value = 'Other unsent native section';
  const release = p.hold(), pending = save('skating');
  rate.value = '79'; bio.focus(); bio.setSelectionRange(3, 8);
  release(); receipt = await pending; assert(receipt.ok);
  assert.equal(p.commands[1].payload.profile.rate, 78); assert(!Object.hasOwn(p.commands[1].payload.profile, 'bio'));
  assert.equal(rate.value, '79'); assert.equal(bio.value, 'Other unsent native section'); assert.equal(bio.selectionEnd, 8);
  assert.equal(section('skating').dataset.editing, 'true'); assert(api.profile.hasUnsavedCoachProfileChanges());
  assert.deepEqual(p.backend.store.readWorkspace().data.coachProfiles.coach1.unknown, { retained: true });
  assert.deepEqual(p.backend.store.readWorkspace().data.slots, before.data.slots); assert.equal(JSON.stringify(p.backend.store.listUsers()), users);
  assert(!Object.hasOwn(p.commands[1].payload.profile, 'name')); assert(!Object.hasOwn(p.commands[1].payload.profile, 'email'));
  // A structural lesson mutation must not redraw the other section's raw native input.
  d.getElementById('openLessonOptionEditor').click();
  d.getElementById('lessonName').value = 'Scoped lesson'; d.getElementById('lessonDuration').value = '45'; d.getElementById('lessonPrice').value = '90';
  d.getElementById('addLessonOption').click(); assert.equal(bio.value, 'Other unsent native section'); assert.equal(rate.value, '79');
  // Unsubmitted unknown fields cannot be accidentally published or cleared by a
  // different section's command, including a definite failure and explicit retry.
  api.owner.replaceCoachProfileDraft('coach1', { ...api.owner.readProfileState('coach1').effective, pendingUnknown: { keep: 7 } });
  const beforeFailure = p.backend.store.readWorkspace();
  p.reject(); const failed = await save('basic'); assert.equal(failed.status, 409);
  assert.deepEqual(p.backend.store.readWorkspace(), beforeFailure);
  assert.equal(bio.value, 'Other unsent native section');
  assert.equal(api.owner.readProfileState('coach1').effective.pendingUnknown.keep, 7);
  const retried = await save('basic'); assert(retried.ok);
  assert(!Object.hasOwn(p.commands.at(-1).payload.profile, 'pendingUnknown'));
  assert.equal(api.owner.readProfileState('coach1').effective.pendingUnknown.keep, 7);
  assert(!Object.hasOwn(p.backend.store.readWorkspace().data.coachProfiles.coach1, 'pendingUnknown'));
  assert.equal(p.errors.length, 0, p.errors.join('\n'));
} finally { p.api.app.initializeCoachApp().destroy(); p.w.close(); }

const s = await freshStudentExperience({ outcomes: ['hold'] });
try {
  const { $, w, doc, api, store, posts } = s;
  $('[data-student-panel="studentAccountPanel"]').click();
  const form = $('#studentAccountForm'), section = key => form.querySelector(`[data-account-section="${key}"]`);
  const edit = key => section(key).querySelector('[data-section-edit]').click();
  const save = key => form.dispatchEvent(new w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: section(key).querySelector('[data-section-save]') }));
  assert.equal(form.querySelectorAll('[role="tab"],[data-account-tab]').length, 0);
  assert.equal(form.querySelectorAll('[data-account-section]:not([hidden])').length, 3);
  assert.equal(form.querySelectorAll('[data-account-link]').length, 3);
  assert.match(section('basic').querySelector('[data-section-summary]').textContent, /仅自己可见/);
  assert.equal($('#studentAccountName').tagName, 'OUTPUT'); assert.equal($('#studentAccountEmail').tagName, 'OUTPUT');
  const before = store.readWorkspace(); const users = JSON.stringify(store.listUsers());
  edit('basic'); edit('skating');
  $('#studentAccountPhone').value = '4805550198'; $('#studentParticipantKind').value = 'adults';
  save('basic'); await waitFor(() => posts.length === 1, 'Scoped student command');
  $('#studentAccountPhone').value = '4805550111';
  s.release(); await waitFor(() => !api.studentCommands.read().busy, 'Student acknowledgement');
  assert.equal(posts[0].command.payload.patch.contact.phone, '4805550198');
  assert(!Object.hasOwn(posts[0].command.payload.patch, 'ageCategory'));
  assert.equal($('#studentAccountPhone').value, '4805550111'); assert.equal($('#studentParticipantKind').value, 'adults');
  assert.equal(section('basic').dataset.editing, 'true'); assert.equal(section('skating').dataset.editing, 'true');
  section('basic').querySelector('[data-section-cancel]').click(); assert.equal($('#studentAccountPhone').value, '4805550198');
  assert.equal($('#studentParticipantKind').value, 'adults');
  save('skating'); await waitFor(() => posts.length === 2 && !api.studentCommands.read().busy, 'Student age acknowledgement');
  assert.equal(posts[1].command.payload.patch.ageCategory, 'adults');
  assert(!Object.hasOwn(posts[1].command.payload.patch, 'participantKind')); assert(!Object.hasOwn(posts[1].command.payload.patch, 'contact'));
  assert.equal(section('skating').dataset.editing, 'false');
  assert.equal(JSON.stringify(store.listUsers()), users); assert.deepEqual(store.readWorkspace().data.slots, before.data.slots);
  const identity = $('#studentAccountName').value; assert.equal($('[data-account-identity-name]').textContent, identity);
  api.initializeStudentApp().destroy(); api.initializeStudentApp();
  assert.equal(form.querySelectorAll('[data-section-edit]').length, 3); assert.equal(form.querySelectorAll('[role="tab"]').length, 0);
} finally { s.close(); }
console.log('Followup D sections PASS: real entries + in-process transactional backend, continuous sections, scoped save/cancel, eventless and later input, validation, unknown/identity/bookings and remount. NOT HTTP/SQLite/native-browser evidence.');
