import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { answerConfirmDialogAndSettle } from './fixtures/confirm-dialog.mjs';
const p = await page();
try {
  const { d, w, api } = p, form = d.getElementById('coachProfileForm');
  const section = key => form.querySelector(`[data-account-section="${key === 'preferences' ? 'skating' : key}"]`);
  const select = key => { const panel = section(key); if (panel.dataset.editing !== 'true') panel.querySelector('[data-section-edit]').click(); };
  const save = key => api.profile.saveCoachProfile({ preventDefault() {}, submitter: section(key).querySelector('[data-section-save]') });
  assert.equal(section('basic').dataset.editing, 'false'); select('basic');
  const before = p.backend.store.readWorkspace(), bio = d.getElementById('coachBio'); bio.value = 'Unsent profile'; // Native/autofill: deliberately no input/change event.
  for (const key of ['skating', 'preferences', 'basic']) { select(key); assert.equal(bio.value, 'Unsent profile'); assert.equal(form.querySelectorAll('[data-account-section]:not([hidden])').length, 2); }
  assert.equal(p.commands.length, 0); assert.deepEqual(p.backend.store.readWorkspace(), before);
  const rate = d.getElementById('coachRate'); rate.value = '0';
  rate.reportValidity(); assert.equal(section('skating').dataset.editing, 'true', 'Native invalid reveals the owning account section before focus.');
  await save('skating'); assert.equal(section('skating').dataset.editing, 'true'); assert.equal(d.activeElement, rate); assert.equal(p.commands.length, 0);
  rate.value = '60';
  for (const rink of d.querySelectorAll('#servedRinks input')) rink.checked = false;
  await save('skating'); assert.equal(section('skating').dataset.editing, 'true'); assert.equal(d.activeElement.name, 'servedRinks'); assert.equal(p.commands.length, 0);
  d.querySelector('#servedRinks input').checked = true;
  const release = p.hold(); const pending = save('basic');
  select('basic'); bio.value = 'Later profile input'; // Also no event after the command was frozen.
  release(); await pending;
  assert.equal(bio.value, 'Later profile input'); assert.equal(p.backend.store.readWorkspace().data.coachProfiles.coach1.bio, 'Unsent profile');
  assert.equal(p.commands[0].payload.profile.bio, 'Unsent profile');
  assert.equal(api.owner.readProfileState('coach1').dirty, true, 'Later native edit stays unsaved after ACK.');
  assert.equal(p.commands.length, 1); assert(!Object.hasOwn(p.commands[0].payload.profile, 'name')); assert(!Object.hasOwn(p.commands[0].payload.profile, 'email'));
  const app = api.app.initializeCoachApp(); app.destroy(); api.app.initializeCoachApp();
  assert.equal(bio.value, 'Later profile input'); assert.equal(form.querySelectorAll('[data-section-edit]').length, 2);
  const button = section('skating').querySelector('[data-section-cancel]'); button.focus(); assert.equal(d.activeElement, button);
  assert.equal(form.querySelectorAll('[data-account-tab],.account-section-liquid').length, 0);
  assert.equal(p.errors.length, 0, p.errors.join('\n'));
} finally { p.api.app.initializeCoachApp().destroy(); p.w.close(); }
console.log('Interaction coach account sections PASS: continuous sections, rate/rink validation focus, scoped draft save and later input, readonly identity, destroy/remount and one editor per section. Mock transport/jsdom.');

// Audit every editable native source, rather than relying on a prior event to
// have updated the one owner. This transport executes the real business API.
{
  const p = await page({ configure(backend) {
    const snapshot = backend.store.readWorkspace();
    Object.assign(snapshot.data.coachProfiles.coach1, {
      bio: 'Saved bio', specialties: [], customSpecialties: ['Saved custom', 'Another custom'],
      selectedCustomSpecialties: ['Saved custom'], unknown: { preserve: [1] },
    });
    backend.store.transaction(() => backend.store.writeWorkspace({ expectedRevision: snapshot.revision, data: snapshot.data }));
    backend.command('s1', 'book', { slotId: 'open1', start: '09:00', lessonId: 'l30', location: 'A' });
  } });
  try {
    const { d, w, api } = p, form = d.getElementById('coachProfileForm'), bio = d.getElementById('coachBio');
    const selected = key => { const panel = form.querySelector(`[data-account-section="${key === 'preferences' ? 'skating' : key}"]`); if (panel.dataset.editing !== 'true') panel.querySelector('[data-section-edit]').click(); };
    const save = key => api.profile.saveCoachProfile({ preventDefault() {}, submitter: form.querySelector(`[data-section-save="${key}"]`) });
    selected('basic'); selected('skating');
    const before = p.backend.store.readWorkspace(), owner = JSON.stringify(api.owner.readProfileState('coach1'));
    const userBytes = JSON.stringify(p.backend.store.listUsers()), bookingBytes = JSON.stringify(before.data.slots);
    assert.equal(api.owner.readProfileState('coach1').dirty, false);
    bio.value = 'Raw unified bio'; bio.focus(); bio.setSelectionRange(2, 5);
    let confirms = 0; w.confirm = () => assert.fail('Native confirm must not be used');
    const decline = async () => { await answerConfirmDialogAndSettle(d, 'cancel'); confirms++; };
    for (let i = 0; i < 3; i++) assert.equal(api.profile.hasUnsavedCoachProfileChanges(), true);
    const unload = new w.Event('beforeunload', { cancelable: true }); w.dispatchEvent(unload); assert(unload.defaultPrevented);
    d.querySelector('[data-coach-panel="bookingsPanel"]').click(); await decline(); assert.equal(form.classList.contains('active'), true);
    assert.equal(bio.value, 'Raw unified bio'); assert.equal(bio.selectionEnd, 5);
    let logoutCalls = 0; const actualFetch = w.fetch;
    w.fetch = (...args) => { if (new URL(args[0]).pathname === '/api/auth/logout') logoutCalls++; return actualFetch(...args); };
    for (const action of ['logout', 'switch']) {
      d.querySelector('[data-account-trigger]').click();
      d.querySelector(action === 'logout' ? '[data-auth-logout]' : '[data-auth-switch]').click();
      await decline();
    }
    assert.equal(logoutCalls, 0, 'Cancel is evaluated before any logout command.'); assert.equal(confirms, 3);
    assert.equal(JSON.stringify(api.owner.readProfileState('coach1')), owner, 'Pure guards do not checkpoint or mark owner dirty.');
    assert.deepEqual(p.backend.store.readWorkspace(), before); assert.equal(p.commands.length, 0);
    const preset = d.querySelector('input[name="coachSpecialties"]'); preset.checked = true;
    const custom = [...d.querySelectorAll('[data-action="toggle-custom-specialty"]')];
    custom.find(input => input.dataset.specialty === 'Saved custom').checked = false;
    custom.find(input => input.dataset.specialty === 'Another custom').checked = true;
    const teaching = d.querySelector('input[name="coachTeachingDisciplines"]'); teaching.checked = true;
    d.getElementById('coachRate').value = '75';
    const row = d.querySelector('.lesson-option-row'); row.querySelector('.lesson-name-input').value = 'Native lesson'; row.querySelector('.lesson-price-input').value = '91.23';
    d.getElementById('travelsToOtherRinks').value = 'negotiable'; d.getElementById('travelConditions').value = 'Native travel conditions';
    d.getElementById('customSpecialtyInput').value = 'Not explicitly added';
    d.getElementById('lessonName').value = 'Not explicitly added lesson';
    d.getElementById('lessonDuration').value = '60'; d.getElementById('lessonPrice').value = '123';
    for (const key of ['skating', 'preferences', 'basic', 'preferences']) selected(key);
    p.reject(); const rejected = await save('basic');
    assert.equal(rejected.status, 409); assert.equal(p.commands[0].payload.profile.bio, 'Raw unified bio');
    assert.equal(api.owner.readProfileState('coach1').effective.bio, 'Raw unified bio');
    assert.equal(api.owner.readProfileState('coach1').saved.bio, 'Saved bio');
    assert.equal(bio.value, 'Raw unified bio'); assert.equal(api.owner.readProfileState('coach1').dirty, true);
    assert.deepEqual(p.backend.store.readWorkspace(), before, 'Definite rejection changes no saved profile or booking.');
    const release = p.hold(), pending = save('basic');
    bio.value = 'Raw after submit'; release(); const accepted = await pending; assert.equal(accepted.ok, true);
    const teachingReceipt = await save('skating'); assert(teachingReceipt.ok);
    assert(!Object.hasOwn(p.commands[1].payload.profile, 'rate')); assert(!Object.hasOwn(p.commands[2].payload.profile, 'bio'));
    const payload = { ...p.commands[1].payload.profile, ...p.commands[2].payload.profile }, saved = p.backend.store.readWorkspace().data.coachProfiles.coach1;
    assert.equal(payload.bio, 'Raw unified bio'); assert.deepEqual([...payload.specialties], [preset.value]); assert.deepEqual([...payload.selectedCustomSpecialties], ['Another custom']);
    assert.equal(payload.rate, 75); assert.equal(payload.lessonOptions[0].name, 'Native lesson'); assert.equal(payload.lessonOptions[0].price, 91.23);
    assert.deepEqual([...payload.teachingDisciplines], [teaching.value]); assert.equal(payload.travelsToOtherRinks, true); assert.equal(payload.travelConditions, 'Native travel conditions');
    assert.deepEqual([...payload.customSpecialties], ['Saved custom', 'Another custom']); assert.equal(payload.lessonOptions.length, before.data.coachProfiles.coach1.lessonOptions.length, 'Add candidates require their explicit action.');
    assert.equal(saved.bio, payload.bio); assert.deepEqual(saved.specialties, [preset.value]); assert.deepEqual(saved.selectedCustomSpecialties, ['Another custom']);
    assert.deepEqual(saved.unknown, { preserve: [1] }); assert.equal(JSON.stringify(p.backend.store.readWorkspace().data.slots), bookingBytes); assert.equal(JSON.stringify(p.backend.store.listUsers()), userBytes);
    assert.equal(bio.value, 'Raw after submit'); assert.equal(api.owner.readProfileState('coach1').dirty, true);
    assert.equal(p.commands.length, 3); assert(!Object.hasOwn(payload, 'name')); assert(!Object.hasOwn(payload, 'email'));
    assert.equal(p.errors.length, 0, p.errors.join('\n'));
  } finally { p.api.app.initializeCoachApp().destroy(); p.w.close(); }
}
console.log('D-002 native coach audit PASS: eventless editable values, pure cancel/unload/logout guards, failure retry, payload and real domain persistence, later raw dirty and immutable identity/bookings.');
