import assert from 'node:assert/strict';
import { endTimeOptions } from '../js/ui/end-time-select.js';

const unset = endTimeOptions('', '');
assert.equal(unset[0].value, '00:15'); assert.equal(unset.at(-1).value, '24:00'); assert.match(unset.at(-1).label, /当日结束/);
const afterStart = endTimeOptions('09:10', '');
assert.equal(afterStart[0].value, '09:15', 'Options begin at the next quarter hour after start');
assert.equal(afterStart.at(-1).value, '24:00', 'Day end stays the final option');
assert.match(afterStart.find(o => o.value === '10:45').label, /1 小时 35 分钟/);
assert.deepEqual(endTimeOptions('23:50', '23:52').map(o => o.value), ['23:52', '24:00'], 'Off-grid saved values are preserved');
assert(endTimeOptions('14:00', '12:30').some(o => o.value === '12:30'), 'An existing earlier value is kept for validation, not silently replaced');
console.log('End time select PASS: 15-minute grid after start, 24:00 last, preserved off-grid values.');
