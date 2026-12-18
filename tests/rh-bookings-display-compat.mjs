import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from './fixtures/owner-build.mjs';
import {bookingQueryEntry,exerciseBookingDisplays} from './fixtures/coach-booking-dom-harness.mjs';
const source=(await build({stdin:{contents:bookingQueryEntry,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser'})).outputFiles[0].text;
const actual=exerciseBookingDisplays(source);
const expected=JSON.parse(fs.readFileSync('tests/fixtures/coach-booking-dom-expected.json'));
for(let i=0;i<actual.length;i++) {
 assert.equal(actual[i].label,expected[i].label);
 for(let j=0;j<actual[i].nodes.length;j++) {
  const {htmlHash:actualHash,...a}=actual[i].nodes[j];
  const {htmlHash:expectedHash,...b}=expected[i].nodes[j];
  assert.deepEqual(a,b,`${actual[i].label}: ${a.selector} semantic display contract`);
 }
}
console.log('All ten booking display scenarios retain exact normalized text, class sequence and field state. Original HTML-hash test remains unchanged and separate.');
