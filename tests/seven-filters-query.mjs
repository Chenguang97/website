import assert from 'node:assert/strict';
import { buildCoachBookingReadModel } from '../js/coach/bookings/queries.js';
const slots=['a','b','c'].map((id,i)=>({id,coachId:'coach',date:'2030-01-07',start:`${9+i}:00`.padStart(5,'0'),end:`${9+i}:30`.padStart(5,'0'),booked:true,location:'Zoom',student:{id,name:id}}));
const requests=slots.map(slot=>({id:`r-${slot.id}`,coachId:'coach',type:'booking-change',bookingId:slot.id,student:slot.student,status:'negotiating',waitingFor:'coach',createdAt:'2030-01-01',expiresAt:'2031-01-01',proposal:{date:'2030-01-08',start:'09:00',end:'09:30',location:'Zoom'},events:[]}));
const snapshot={slots,publishedSlots:slots,bookingRequests:requests,blockedExceptions:[]};const before=JSON.stringify(snapshot);
const options={snapshot,coachId:'coach',weekStart:'2030-01-07',clock:{at:new Date('2030-01-07T08:00:00')},cancellationLeadMinutes:0};
for(const selected of [null,['id:a','id:c'],['id:a','id:b','id:c'],[],null]){
 const model=buildCoachBookingReadModel({...options,studentKeys:selected});const ids=selected===null?['a','b','c']:selected.map(k=>k.slice(3));
 assert.deepEqual(model.bookings.map(b=>b.id),ids);assert.deepEqual(model.requests.map(r=>r.id).sort(),ids.map(id=>`r-${id}`).sort());assert.equal(model.weekCount,ids.length);assert.equal(model.visiblePendingCount,ids.length);assert.equal(model.pendingCount,3,'Global pending capability/count is not silently changed by selection');assert.equal(model.hasStudentFilter,selected!==null);assert.equal(model.students.length,3,'Filtering never destroys the available selection catalog');
}
assert.equal(buildCoachBookingReadModel({...options,studentKeys:null,requestStudentKeys:[]}).bookings.length,3);
assert.equal(buildCoachBookingReadModel({...options,studentKeys:null,requestStudentKeys:[]}).requests.length,0);
assert.equal(buildCoachBookingReadModel({...options,studentKeys:[],requestStudentKeys:null}).requests.length,3);
assert.equal(buildCoachBookingReadModel({...options,studentKeys:['unknown']}).bookings.length,0);
assert.equal(JSON.stringify(snapshot),before);
console.log('Seven filters query PASS: null/all vs explicit empty, three-item sequence for actual booking/request/calendar predicates and visible pending counts; independent request scope, unknown keys and unchanged snapshot/catalog/global pending count.');
