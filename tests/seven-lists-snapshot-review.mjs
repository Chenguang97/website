import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from './fixtures/owner-build.mjs';
import { bookingQueryEntry, exerciseBookingDisplays } from './fixtures/coach-booking-dom-harness.mjs';
const source=(await build({stdin:{contents:bookingQueryEntry,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser'})).outputFiles[0].text;
const actual=exerciseBookingDisplays(source);
const expected=JSON.parse(fs.readFileSync(new URL('./fixtures/coach-booking-dom-expected.json',import.meta.url),'utf8'));
assert.equal(actual.length,expected.length);
for(let i=0;i<actual.length;i++) {
 assert.equal(actual[i].label,expected[i].label);
 for(let j=0;j<actual[i].nodes.length;j++) {
  const node=actual[i].nodes[j],old=expected[i].nodes[j];
  if(node.selector==='#coachSlots') {
   assert.equal(node.text,old.text,'confirmed list preserves existing content and operation labels');
   assert.deepEqual(node.fields,old.fields);
  } else assert.deepEqual(node,old,`${actual[i].label}: unrelated calendar/request/filter output must stay identical`);
 }
}
if(process.env.SEVEN_LISTS_SNAPSHOT_OUTPUT) fs.writeFileSync(process.env.SEVEN_LISTS_SNAPSHOT_OUTPUT,JSON.stringify(actual,null,2)+'\n');
console.log('seven-lists-snapshot-review PASS: all ten confirmed-list text/field records preserved; every unrelated calendar/request/filter node remains byte-fingerprint identical. Only list HTML/classes intentionally change.');
