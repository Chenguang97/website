import assert from 'node:assert/strict';
import { connectServiceSource } from '../js/core/config.js';
import { isPastCalendarCell } from '../js/core/utils-data.js';
import { createZonedWallTime } from '../js/domain/zoned-wall-time.mjs';
let zone = 'America/Phoenix';
const user = { id: 'c', role: 'coach', coachId: 'c', status: 'active' };
connectServiceSource({
  readContext: () => ({ service: true, mode: 'service', user }),
  readSession: () => ({ user }),
  readBootstrap: () => ({ service: true, user, capabilities: { timeZone: zone }, data: { coachProfiles: {}, rinks: [] } }),
  readPublicCoachProfiles: () => [],
});
for (zone of ['America/Phoenix', 'America/New_York', 'Asia/Tokyo']) {
  const date = '2035-01-08', time = createZonedWallTime(zone);
  for (const [minute, end] of [[0, '00:15'], [780, '13:15'], [1425, '24:00']]) {
    const cutoff = time.instant(date, end);
    assert.equal(isPastCalendarCell(date, minute, new Date(cutoff.getTime() - 1), 15), false);
    assert.equal(isPastCalendarCell(date, minute, cutoff, 15), false, 'Retain strict end < now boundary');
    assert.equal(isPastCalendarCell(date, minute, new Date(cutoff.getTime() + 1), 15), true);
  }
  const at = time.instant(date, '13:20');
  assert.equal(isPastCalendarCell(date, 780, at, 15), true);
  assert.equal(isPastCalendarCell(date, 780, at), false, 'Old default stays 30 minutes');
  assert.equal(isPastCalendarCell(date, 780, at, 30), isPastCalendarCell(date, 780, at));
}
console.log('Cell duration PASS: actual product clocks in Phoenix/NewYork/Tokyo; 15min first/mid/23:45 cells, exact millisecond boundary, unchanged default30.');
