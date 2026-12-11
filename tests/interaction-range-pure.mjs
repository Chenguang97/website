import assert from 'node:assert/strict';
import { calendarTimeRange } from '../js/ui/calendar-time-range.mjs';
import { studentTimeline, layoutStudentEvents } from '../js/student/calendar-layout.mjs';
const row=(start,end)=>({start,end});
for(const [rows,expected] of [[[],{start:360,end:1080}],[[row('02:30','04:00')],{start:150,end:240}],[[row('23:15','24:00')],{start:1380,end:1440}],[[row('02:31','03:07'),row('22:55','23:59')],{start:150,end:1440}],[[row('09:05','09:45')],{start:540,end:600}]]){
 const before=JSON.stringify(rows);assert.deepEqual(calendarTimeRange(rows),expected);for(let i=0;i<3;i++){assert.deepEqual(calendarTimeRange(rows,{fullDay:true}),{start:0,end:1440});assert.deepEqual(calendarTimeRange(rows),expected)}assert.equal(JSON.stringify(rows),before);
}
assert.deepEqual(calendarTimeRange([row('bad','11:00'),row('23:00','22:00'),row('-1:00','25:00')]),{start:360,end:1080});
const times=studentTimeline([row('02:30','03:15'),row('23:45','24:00')],{step:15});assert.equal(times.start,150);assert.equal(times.end,1440);assert(times.ticks.every((x,i,a)=>!i||x-a[i-1]===15));assert(times.ticks.includes(720),'Interior gaps remain continuous');
const filtered=studentTimeline([row('09:05','09:45')],{step:15});assert.equal(filtered.start,540);assert.equal(filtered.end,585);
const event=layoutStudentEvents([{slot:{date:'2035-01-01',start:'02:35',end:'03:05'}}],150)[0];assert.equal(event.offset,5);assert.equal(event.duration,30);
console.log('Interaction range pure PASS: true earliest/latest, 02:30/nonround/24:00, continuous interior, empty defaults, repeated full24h/collapse, filtered timeline, minute-exact event offsets and no record mutation.');
