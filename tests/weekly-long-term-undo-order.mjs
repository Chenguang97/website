import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';
import { setup, now, profile } from './product-domain-support/fixture.mjs';

const code = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { connectServiceSource } from './js/core/config.js';
    export async function mount(packet) {
      connectServiceSource({ readContext:()=>({mode:'service',service:true,user:packet.user}),
        readSession:()=>({user:packet.user}), readBootstrap:()=>packet, readPublicCoachProfiles:()=>[] });
      return { ...await import('./js/core/state.js'), ...await import('./js/core/availability-operations.js') };
    }
  ` }, bundle: true, write: false, format: 'iife', globalName: 'undoOrderTest',
})).outputFiles[0].text;
const dom = new JSDOM('', { url: 'https://undo-order.test', runScripts: 'outside-only', beforeParse(w) {
  const NativeDate = w.Date;
  w.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2035-01-01T15:00:00Z'])); } };
} });
try {
  const savedProfile = profile();
  savedProfile.lessonOptions = savedProfile.lessonOptions.map(row => row.id === 'l30' ? { ...row, price: 188.88 } : row);
  const supply = ['2035-01-08', '2035-01-15', '2035-01-22'].map((date, index) => ({
    id: `old-week-${index}`, coachId: 'coach1', date, start: '09:07', end: '12:13', location: 'Zoom',
    booked: false, note: 'original supply', unknown: { preserved: index + 1 },
  }));
  const f = setup({ slots: supply, coachProfiles: { coach1: savedProfile, coach2: profile('Other') } });
  const bookingId = f.command('s1', 'book', { slotId: 'old-week-1', start: '10:00', lessonId: 'l30' }).result.bookingId;
  const backendBefore = f.store.readWorkspace();
  const user = f.store.findUserById('c1'), w = dom.window;
  w.eval(code);
  const a = await w.undoOrderTest.mount(f.service.bootstrap(user, now));
  const plain = value => JSON.parse(JSON.stringify(value));
  const schedule = () => {
    const { revision, ...facts } = a.readScheduleState();
    return JSON.stringify(facts); // Keep the actual array order. Only the monotonic revision is excluded.
  };
  const published = () => {
    const state = a.readScheduleState();
    return JSON.stringify([state.publishedSlots, state.publishedScheduling, state.publishedBlockedExceptions, state.coachProfiles]);
  };
  const historyCount = () => a.fixture.inspect().undoStack.filter(row => row.type === 'availability').length;
  const booking = a.readScheduleState().slots.find(row => row.id === bookingId);
  const bookingBytes = JSON.stringify(booking);
  assert.equal(booking.lessonPrice, 188.88);
  assert.equal(booking.studentUserId, 's1');
  assert.equal(booking.consumedAvailabilitySlots[0].unknown.preserved, 2);
  const originalSlots = a.readScheduleState().slots, originalBytes = JSON.stringify(originalSlots);
  const originalPublished = published(), originalStorage = JSON.stringify({ ...w.localStorage });
  const changed = a.changeCoachAvailabilityScope('coach1', { mode: 'weekly', start: '2035-01-08', end: null });
  assert(changed.ok && changed.patternApplied, changed.message);
  assert.equal(historyCount(), 1);
  assert.equal(JSON.stringify(originalSlots), originalBytes, 'Scope command cannot sort/mutate an earlier shared snapshot');
  assert.strictEqual(a.readScheduleState().slots.find(row => row.id === bookingId), booking, 'Scope projection retains the original booking object');
  assert(a.readScheduleState().scheduling.templates.length > 0);
  assert(a.readScheduleState().slots.some(row => !row.booked && row.weeklyTemplateId));
  const beforePaste = schedule(), beforeChanges = JSON.stringify(a.readAvailabilityChanges());
  const clip = a.copyCoachAvailabilitySelection('coach1', [
    { date: '2035-01-08', start: '09:17', end: '09:37' },
    { date: '2035-01-08', start: '10:17', end: '10:37' },
  ]);
  assert(clip.ok); assert.equal(clip.clipboard.ranges.length, 2);
  assert.equal(schedule(), beforePaste, 'Copy is not a business write');
  assert.equal(historyCount(), 1);
  const pasted = a.editCoachCalendarAvailability('coach1', { kind: 'paste', clipboard: clip.clipboard,
    target: { date: '2035-01-09', start: '13:17' }, scope: { mode: 'dates', start: '2035-01-09', end: '2035-01-09' } });
  assert(pasted.ok && pasted.changed, pasted.message);
  assert.equal(historyCount(), 2, 'One multi-piece paste adds one history step');
  const afterPaste = schedule(), afterChanges = JSON.stringify(a.readAvailabilityChanges());
  assert.notEqual(afterPaste, beforePaste);
  assert.strictEqual(a.readScheduleState().slots.find(row => row.id === bookingId), booking);
  assert.equal(JSON.stringify(booking), bookingBytes);
  assert.equal(published(), originalPublished); assert.equal(JSON.stringify({ ...w.localStorage }), originalStorage);
  assert(a.undoAvailabilityDraft().ok);
  const afterUndo = schedule();
  if (afterUndo !== beforePaste) {
    const beforeRows = JSON.parse(beforePaste).slots, afterRows = JSON.parse(afterUndo).slots;
    const byId = new Map(afterRows.map(row => [row.id, row]));
    console.error(JSON.stringify({ diagnosticOnly: true,
      beforeIds: beforeRows.map(row => row.id), afterUndoIds: afterRows.map(row => row.id),
      identicalRowsById: beforeRows.length === afterRows.length && beforeRows.every(row => JSON.stringify(row) === JSON.stringify(byId.get(row.id))),
      bookingUnchanged: JSON.stringify(byId.get(bookingId)) === bookingBytes,
    }, null, 2));
  }
  assert.equal(afterUndo, beforePaste, 'One undo restores the whole multi-piece paste snapshot in its original array order');
  assert.equal(JSON.stringify(a.readAvailabilityChanges()), beforeChanges);
  assert.equal(historyCount(), 1);
  assert(a.readAvailabilityHistory().canRedo);
  assert(a.redoAvailabilityDraft().ok);
  assert.equal(schedule(), afterPaste, 'One redo restores the whole multi-piece paste snapshot exactly');
  assert.equal(JSON.stringify(a.readAvailabilityChanges()), afterChanges);
  assert.equal(historyCount(), 2);
  assert.equal(JSON.stringify(a.readScheduleState().slots.find(row => row.id === bookingId)), bookingBytes);
  assert.strictEqual(a.readScheduleState().slots.find(row => row.id === bookingId), booking);
  assert.equal(published(), originalPublished); assert.equal(JSON.stringify({ ...w.localStorage }), originalStorage);
  assert.deepEqual(f.store.readWorkspace(), backendBefore, 'Local scope/paste/history operations cannot publish backend facts');
  assert.deepEqual(plain(a.readProfileState('coach1').saved.lessonOptions), savedProfile.lessonOptions);
  console.log('Scope/paste undo order PASS: real booked lesson + repeated materialized weekly source, canonical scope commit, strict complete schedule Undo/Redo excluding revision only, shared input and booking identity/price/unknown preserved, no publication/storage writes. Memory service/jsdom, NO TCP.');
} finally { dom.window.close(); }
