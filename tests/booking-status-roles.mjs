import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

if (!process.argv.includes('--child')) {
  for (const zone of ['America/Phoenix', 'America/New_York', 'Asia/Tokyo']) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child'], { env: { ...process.env, TZ: zone }, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, `${zone}\n${result.stdout}\n${result.stderr}\n${result.error || ''}`);
    process.stdout.write(result.stdout);
  }
} else {
  const source = (await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { productClient } from './js/service/runtime.js';
    export async function mount(packet, local) {
      await productClient.getSession();
      if (!local) { const receipt = await productClient.getBootstrap(); if (!receipt.ok) throw new Error(JSON.stringify(receipt)); }
      const owner = await import('./js/core/state.js');
      if (local) owner.receivePublishedSchedule({ slots: packet.data.slots, scheduling: packet.data.scheduling, blockedExceptions: [] });
      const history = await import('./js/student/history-render.js');
      const details = await import('./js/ui/booking-details.js');
      const rules = await import('./js/core/scheduling-rules.js');
      return { owner, history, details, rules, client: productClient };
    }
  ` }, bundle: true, write: false, format: 'iife', globalName: 'statusTest' })).outputFiles[0].text;
  async function scenario(local) {
    let at = '2035-01-08T15:15:00Z', responsePacket, clockReads = 0;
    const errors = [], console = new VirtualConsole();
    console.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(fs.readFileSync('student/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {
      url: 'https://status.test/student/?access=full', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
      beforeParse(w) {
        const NativeDate = w.Date;
        w.Date = class extends NativeDate {
          constructor(...args) { if (!args.length) clockReads++; super(...(args.length ? args : [at])); }
          static now() { return new NativeDate(at).getTime(); }
        };
        w.fetch = async (url, options = {}) => {
          assert.equal(options.method || 'GET', 'GET');
          if (local) return { ok: false, status: 404, headers: new Headers({ 'content-type': 'text/html' }), text: async () => '<!doctype html><html>404 Not Found</html>' };
          const payload = new URL(url).pathname === '/api/auth/session' ? { service: true, user: responsePacket.user, csrfToken: 'csrf' } : responsePacket;
          return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(payload) };
        };
        w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        w.HTMLDialogElement.prototype.close = function () { this.open = false; };
      },
    });
    try {
      const w = dom.window, d = w.document;
      w.eval(source);
      const user = { id: 'student-account', role: 'student', status: 'active' };
      const booking = { id: 'b', coachId: 'maya', booked: true, status: 'Booked', date: '2035-01-08', start: '09:00', end: '09:30', location: 'Zoom', lessonPrice: 77.25, student: { id: 's', name: 'Status Student', unknown: 1 }, unknown: { keep: true } };
      const packet = { service: true, user, capabilities: { timeZone: 'America/Phoenix' }, revision: 1, data: {
        schemaVersion: 1, slots: [booking], coachProfiles: { maya: { name: 'Coach', cancellationLeadMinutes: 0, lessonOptions: [], servedRinks: [] } },
        blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [], scheduling: { configs: {}, templates: [], blocks: [], locks: [], dateOverrides: [], generatedConfigFingerprints: {}, suggestions: [] },
      } };
      responsePacket = packet;
      const api = await w.statusTest.mount(packet, local);
      const snapshot = () => JSON.stringify({ state: api.owner.readScheduleState(), storage: { ...w.localStorage } });
      const before = snapshot();
      for (const instant of ['2035-01-08T15:15:00Z', '2035-01-08T16:15:00Z', '2035-01-08T16:30:00Z', '2035-01-08T16:30:00.001Z']) {
        at = instant;
        const past = api.rules.isPastStudentBooking(booking, new w.Date(at));
        clockReads = 0;
        api.history.renderStudentOwnBookings();
        assert.equal(clockReads, 1, 'Grouping, card class/label and cancellation share one captured event instant');
        const card = d.querySelector('.student-mini-booking');
        assert(card);
        assert.equal(card.classList.contains('is-past'), past);
        const heading = card.closest('.student-booking-section').querySelector('h4');
        assert.equal(heading.textContent, '2035年1月8日 · 周一');
        assert.equal(heading.querySelector('time').getAttribute('datetime'), booking.date, 'Unified date heading retains the actual booking civil date in every host time zone.');
        assert.equal(card.dataset.bookingStatus, past ? 'completed' : 'upcoming', 'Date-grouped list retains the same captured product-clock classification.');
        assert(card.textContent.includes(past ? '已结束' : '预约成功'));
        clockReads = 0;
        api.details.openBookingDetails('b');
        assert.equal(clockReads, 1, 'Details status and cancellation share one captured event instant');
        const status = [...d.querySelectorAll('#bookingDetailsBody > div')].find(row => row.querySelector('span')?.textContent === '状态').querySelector('strong').textContent;
        assert.equal(status, past ? '已结束' : '预约成功');
        const cancellation = api.rules.getBookingCancellationEligibility(booking, new w.Date(at));
        assert.equal(d.getElementById('removeBookingDetails').hidden, !cancellation.allowed);
        assert.equal(snapshot(), before, 'History/details only render; booking/status/price/student/unknown/storage remain unchanged');
      }
      const cancelled = { ...booking, status: ' cancelled ' };
      if (local) api.owner.receivePublishedSchedule({ slots: [cancelled], scheduling: packet.data.scheduling, blockedExceptions: [] });
      else {
        responsePacket = { ...packet, revision: 2, data: { ...packet.data, slots: [cancelled] } };
        assert.equal((await api.client.getBootstrap()).ok, true);
        const latest = api.client.readBootstrap();
        assert.equal(api.owner.receiveServiceProjection({ actorId: user.id, revision: latest.revision, sequence: latest.sequence, data: latest.data }).ok, true);
      }
      api.history.renderStudentOwnBookings();
      assert(d.querySelector('.student-mini-booking').textContent.includes('已取消'));
      api.details.openBookingDetails('b');
      assert(d.getElementById('bookingDetailsBody').textContent.includes('已取消'));
      assert.equal(d.getElementById('removeBookingDetails').hidden, true);
      assert.deepEqual(errors, []);
    } finally { dom.window.close(); }
  }
  await scenario(false);
  await scenario(true);
  console.log(`${process.env.TZ} role status PASS: real runtime binder/owner, student grouping/classes and shared details consistent, exact end/cancellation and unchanged data; service/local jsdom, no HTTP/browser claim.`);
}
