import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from './fixtures/owner-build.mjs';
import { bookingQueryEntry, exerciseBookingDisplays } from './fixtures/coach-booking-dom-harness.mjs';
const source = (await build({ stdin: { contents: bookingQueryEntry, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', platform: 'browser' })).outputFiles[0].text;
const expected = JSON.parse(fs.readFileSync(new URL('./fixtures/coach-booking-dom-expected.json', import.meta.url), 'utf8'));
assert.deepEqual(exerciseBookingDisplays(source), expected);
console.log('Coach booking display PASS: ten frozen baseline list/calendar/request DOM text, class and complete HTML fingerprints; renders leave owner/storage unchanged.');
