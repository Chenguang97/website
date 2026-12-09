import assert from 'node:assert/strict';
import { page } from './coach-editor-support/page.mjs';
import { date } from './product-domain-support/fixture.mjs';
const plain = value => JSON.parse(JSON.stringify(value));
const datesScope = { mode: 'dates', start: date, end: '2035-01-31' };
const p = await page({ configure(backend) {
  backend.store.transaction(() => {
    const snapshot = backend.store.readWorkspace();
    snapshot.data.scheduling.editingScopes = { coach1: datesScope };
    snapshot.data.scheduling.templates = [{ id: 'legacy-real-week', coachId: 'coach1', effectiveFrom: date,
      workWeek: [{ weekday: 0, start: '14:07', end: '15:13', location: 'Zoom', note: 'weekly-note' }], unknown: { retained: true } }];
    backend.store.writeWorkspace({ expectedRevision: snapshot.revision, data: snapshot.data });
  });
  backend.command('s1', 'book', { slotId: 'open1', start: '09:00', lessonId: 'l30', location: 'A' });
} });
try {
  const { api, d, w, commands, backend } = p;
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();
  const node = id => d.getElementById(id);
  const scope = () => plain(api.owner.readCoachAvailabilityScope('coach1'));
  const state = () => JSON.stringify(api.owner.readScheduleState());
  const booking = plain(backend.store.readWorkspace().data.slots.find(row => row.booked));
  assert.equal(node('coachPlannerScope'), null, 'No hidden selector or input keeps the retired primary mode');
  assert.equal(commands.length, 0);
  assert.equal(api.owner.readAvailabilityChanges().dirty, false);
  assert.deepEqual(scope(), datesScope, 'Mount projects weekly without silently changing a legacy owner');
  assert.equal(api.scope.getPlanningScope().mode, 'weekly');
  assert.equal(api.scope.getPlanningScope().end, null, 'Safe weekly reader restores the actual canonical template');
  assert.equal(node('coachLegacyDates').hidden, false);
  const initial = state();
  node('nextCalendarWeek').click();
  d.querySelector('[data-method="dropdownPanel"]').click();
  d.querySelector('.availability-day-add').click();
  assert.equal(node('coachWorkTimeDialog').open, false);
  const denied = api.availability.changeCalendarAvailability({kind:'draw',ranges:[{date,start:'17:07',end:'17:39',location:'Zoom'}],scope:api.scope.getPlanningScope()});
  assert.equal(denied.ok, false);
  assert.equal(state(), initial, 'Browsing, add and direct UI action do not execute dates or convert weekly');

  // An actual unrelated profile save is never a scope conversion.
  d.querySelector('[data-coach-panel="profilePanel"]').click();
  node('coachBio').value = 'Profile edit with legacy availability';
  node('coachBio').dispatchEvent(new w.Event('input', { bubbles: true }));
  await api.profile.saveCoachProfile({ preventDefault() {} });
  assert.deepEqual(scope(), datesScope);
  assert.deepEqual(plain(backend.store.readWorkspace().data.scheduling.editingScopes.coach1), datesScope);
  d.querySelector('[data-coach-panel="availabilityPanel"]').click();

  // Dirty dates cannot be mixed into an explicit weekly migration, even by a
  // synthetic click on a disabled button. They retain their original DTO mode.
  api.owner.addAvailabilityBlocks([{ id:'legacy-dirty-block', coachId:'coach1', date, start:'19:07', end:'19:39', reason:'original draft', note:'retained note' }]);
  api.render.renderCoachPage();
  assert.equal(node('enterCoachWeekly').disabled, true);
  const dirty = state();
  node('enterCoachWeekly').dispatchEvent(new w.MouseEvent('click', { bubbles:true }));
  assert.equal(state(), dirty);
  p.reject();
  await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty, true);
  assert.deepEqual(scope(), datesScope);
  assert.deepEqual(plain(commands.at(-1).payload.editingScope), datesScope);
  assert.equal(backend.store.readWorkspace().data.blockedExceptions.some(row => row.id === 'legacy-dirty-block'), false);
  await api.availability.saveAvailabilityChanges();
  assert.equal(api.owner.readAvailabilityChanges().dirty, false);
  assert.deepEqual(plain(commands.at(-1).payload.editingScope), datesScope);
  assert.equal(node('enterCoachWeekly').disabled, false);
  assert.equal(backend.store.readWorkspace().data.blockedExceptions.find(row => row.id === 'legacy-dirty-block').note, 'retained note');

  // Explicit discard has its own confirmation and does not remove saved dates,
  // unknown template metadata, exceptions or established appointment facts.
  api.owner.addAvailabilityBlocks([{id:'discard-me',coachId:'coach1',date,start:'20:00',end:'20:30',reason:'discard'}]);
  api.render.renderCoachPage();
  w.confirm = () => false;
  node('discardCoachLegacyDates').click();
  assert.equal(api.owner.readAvailabilityChanges().dirty, true);
  w.confirm = () => true;
  node('discardCoachLegacyDates').click();
  assert.equal(api.owner.readAvailabilityChanges().dirty, false);
  assert.deepEqual(scope(), datesScope);
  assert.equal(api.owner.readScheduleState().blockedExceptions.some(row => row.id === 'discard-me'), false);
  assert.equal(api.owner.readScheduleState().blockedExceptions.some(row => row.id === 'legacy-dirty-block'), true);
  node('enterCoachWeekly').click();
  assert.equal(scope().mode, 'weekly');
  assert.equal(scope().end, null);
  assert.equal(node('coachLegacyDates').hidden, true);
  assert.equal(node('coachPlannerFrom').disabled, false);
  api.owner.undoAvailabilityDraft(); api.render.renderCoachPage();
  assert.deepEqual(scope(), datesScope);
  assert.equal(node('coachLegacyDates').hidden, false, 'External undo restores the migration guard');
  api.owner.redoAvailabilityDraft(); api.render.renderCoachPage();
  assert.equal(scope().mode, 'weekly');
  await api.availability.saveAvailabilityChanges();
  await api.service.refreshCoachService();
  assert.equal(scope().mode, 'weekly');
  assert.equal(scope().end, null);
  const beforeRetiredCommand = state();
  const rejectedDates = api.availability.changeCalendarAvailability({kind:'draw',ranges:[{date,start:'17:07',end:'17:39',location:'Zoom'}],scope:datesScope});
  assert.equal(rejectedDates.ok, false);
  assert.equal(state(), beforeRetiredCommand, 'Even a stale UI caller cannot execute a dates draw through the primary action boundary');
  assert.deepEqual(plain(backend.store.readWorkspace().data.slots.find(row => row.id === booking.id)), booking);
  assert.deepEqual(plain(api.owner.readScheduleState().scheduling.templates.find(row => row.id === 'legacy-real-week').unknown), {retained:true});
  assert.deepEqual(p.errors, []);
  console.log('Weekly-only compatibility PASS: real owner/mock service, readonly legacy entry, main command guards, profile save isolation, dirty dates original DTO/rejected+successful Save, explicit confirmed discard, safe weekly migration+undo/redo/refresh, booking/metadata protection.');
} finally { p.dom.window.close(); }
