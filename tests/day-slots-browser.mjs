// Run only against this task's isolated headless browser and local test server.
// node tests/day-slots-browser.mjs [debug-port] [server-port] [evidence-directory]
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const [debugPort = '9383', serverPort = '4383', evidence = '/private/tmp/day-slots-evidence'] = process.argv.slice(2);
await fs.mkdir(evidence, { recursive: true });
const pages = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
  if (message.id) { const job = pending.get(message.id); pending.delete(message.id); message.error ? job.reject(message.error) : job.resolve(message.result); }
});
const call = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const run = async expression => {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
};
async function ready() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await run(`!!document.querySelector('.availability-week-day')`)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Coach page did not initialize');
}
await call('Runtime.enable'); await call('Page.enable');
await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1150, deviceScaleFactor: 1, mobile: false });
await call('Page.navigate', { url: `http://127.0.0.1:${serverPort}/coach/` }); await ready();
await run('localStorage.clear()');
await call('Page.reload'); await new Promise(resolve => setTimeout(resolve, 500)); await ready();
const result = await run(`(async () => {
  const q = s => document.querySelector(s), check = (ok, message) => { if (!ok) throw Error(message); };
  const field = (id, value) => { const input = q('#' + id); input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };
  const { readScheduleState, readAvailabilityChanges } = await import('/js/core/state.js');
  const u = await import('/js/core/utils-data.js');
  const start = u.startOfWeekIso(u.addDaysIso(u.todayIso(), 7));
  q('[data-coach-panel="availabilityPanel"]').click();
  field('calendarWeekStart', start); field('coachPlannerFrom', start); field('coachPlannerTo', u.addDaysIso(start, 13));
  const booking = {id:'day-slot-booking',coachId:'maya',date:u.addDaysIso(start,6),start:'09:00',end:'09:30',location:'Zoom',booked:true,status:'Booked'};
  const {persistBookingSchedule} = await import('/js/core/scheduling-transactions.js');
  check(persistBookingSchedule({slots:[booking]}).ok,'Seed the same booking in local storage and memory');
  (await import('/js/coach/availability/render.js')).renderAvailabilityData();
  const published = JSON.stringify(readScheduleState().publishedSlots);
  const days = () => [...document.querySelectorAll('#dropdownOpenSlots .availability-week-day')];
  const sunday = () => days()[6];
  const card = () => [...sunday().querySelectorAll('.availability-range-card')].find(node => node.textContent.includes('14:07'));
  check(days().length === 7 && days().every(day => day.querySelector('.availability-day-add')), 'All seven daily entries required');
  check(!q('#availabilityForm') && !q('#availabilityAddPanel'), 'Old form must be removed');
  q('[data-method="dropdownPanel"]').click();
  sunday().querySelector('.availability-day-add').click();
  field('coachWorkTimeStart','14:07'); field('coachWorkTimeEnd','15:13'); field('coachWorkTimeLocation','Zoom'); field('coachWorkTimeMemo','周日分钟备注');
  q('#coachWorkTimeForm').requestSubmit(); check(card(), 'Sunday add missing');
  card().click(); check(q('#coachWorkTimeMemo').value === '周日分钟备注','Note missing');
  field('coachWorkTimeEnd','15:21'); q('#coachWorkTimeForm').requestSubmit();
  const scope = ['coachPlannerFrom','coachPlannerTo'].map(id => q('#'+id).value);
  q('[data-method="calendarPanel"]').click();
  const block = () => [...document.querySelectorAll('.calendar-open-block')].find(node => node.getAttribute('aria-label').includes('14:07–15:21'));
  check(block(),'Overview edit missing from calendar');
  function editBlock(node) {
    node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
    check(!q('#coachOpenContextMenu').hidden,'Context menu not opened');
    q('#coachOpenContextMenu [data-calendar-action="edit"]').click();
    check(q('#coachWorkTimeDialog').open,'Calendar editor not opened');
  }
  editBlock(block());
  field('coachWorkTimeLocation','Polar Ice Rink'); field('coachWorkTimeMemo','日历修改备注'); q('#coachWorkTimeForm').requestSubmit();
  q('[data-method="dropdownPanel"]').click(); card().click();
  check(q('#coachWorkTimeLocation').value === 'Polar Ice Rink' && q('#coachWorkTimeMemo').value === '日历修改备注', 'Calendar location/note edit missing from overview');
  q('#cancelCoachWorkTime').click();
  check(JSON.stringify(readScheduleState().publishedSlots) === published,'Draft unexpectedly published');
  check(JSON.stringify(scope) === JSON.stringify(['coachPlannerFrom','coachPlannerTo'].map(id => q('#'+id).value)),'Switch reset scope');
  check(JSON.stringify(readScheduleState().slots.find(slot => slot.id === booking.id)) === JSON.stringify(booking),'Booking changed');
  q('[data-method="calendarPanel"]').click();
  if (!q('#dragCalendar .calendar-cell[data-day-index="5"][data-minutes="960"]')) q('#toggleCalendarHours').click();
  q('#calendarRinkOptions [data-rink="Zoom"]').click();
  q('#dragCalendar .calendar-cell[data-day-index="5"][data-minutes="960"]').click();
  q('#calendarRinkOptions [data-rink=""]').click();
  q('[data-method="dropdownPanel"]').click();
  const saturdayCard = () => [...days()[5].querySelectorAll('.availability-range-card')].find(node=>node.textContent.includes('16:00'));
  check(saturdayCard(),'Calendar add missing from Saturday overview');
  saturdayCard().click(); field('coachWorkTimeMemo','Saturday calendar add'); q('#coachWorkTimeForm').requestSubmit();
  q('[data-method="calendarPanel"]').click();
  editBlock([...document.querySelectorAll('.calendar-open-block')].find(node=>node.getAttribute('aria-label').includes('16:00–16:30')));
  check(q('#coachWorkTimeMemo').value === 'Saturday calendar add','Overview note missing from calendar');
  q('#deleteCoachWorkTime').click();
  check(q('#coachCalendarDeleteDialog').open,'Delete confirmation missing');
  q('#coachCalendarDeleteForm').requestSubmit(); q('[data-method="dropdownPanel"]').click();
  check(!saturdayCard(),'Calendar deletion missing from overview');
  q('#saveAvailability').click();
  check(!readAvailabilityChanges().dirty,'Save remained dirty');
  const ids = [...document.querySelectorAll('[id]')].map(node => node.id); check(ids.length === new Set(ids).size,'Duplicate IDs');
  q('#dropdownPanel').scrollIntoView();
  return {start, sunday:u.addDaysIso(start,6), booking, scope};
})()`);
await new Promise(resolve => setTimeout(resolve, 400));
await fs.writeFile(`${evidence}/overview-desktop.png`, Buffer.from((await call('Page.captureScreenshot', {format:'png'})).data, 'base64'));
await call('Page.reload'); await new Promise(resolve => setTimeout(resolve, 500)); await ready();
await run(`(async () => {
  const q=s=>document.querySelector(s), check=(ok,m)=>{if(!ok)throw Error(m);};
  const field=(id,value)=>{q('#'+id).value=value;q('#'+id).dispatchEvent(new Event('change',{bubbles:true}));};
  field('calendarWeekStart',${JSON.stringify(result.start)});field('coachPlannerFrom',${JSON.stringify(result.start)});field('coachPlannerTo',${JSON.stringify(result.scope[1])});
  q('[data-coach-panel="availabilityPanel"]').click();q('[data-method="dropdownPanel"]').click();
  const day=()=>document.querySelectorAll('.availability-week-day')[6];
  const card=()=>[...day().querySelectorAll('.availability-range-card')].find(node=>node.textContent.includes('14:07–15:21'));
  check(card(),'Saved minute range missing on reload');card().click();
  check(q('#coachWorkTimeLocation').value==='Polar Ice Rink' && q('#coachWorkTimeMemo').value==='日历修改备注','Saved location/note missing');
  q('#deleteCoachWorkTime').click();
  check(q('#coachCalendarDeleteDialog').open,'Delete confirmation missing');
  q('#coachCalendarDeleteForm').requestSubmit(); check(!card(),'Overview delete failed');
  q('[data-method="calendarPanel"]').click();
  check(![...document.querySelectorAll('.calendar-open-block')].some(node=>node.getAttribute('aria-label').includes('14:07')),'Calendar delete did not sync');
  const {readScheduleState}=await import('/js/core/state.js');
  const booking=readScheduleState().slots.find(slot=>slot.id==='day-slot-booking');check(booking && Object.entries(${JSON.stringify(result.booking)}).every(([key,value])=>booking[key]===value),'Booking changed after reload/delete');
  q('#saveAvailability').click();
})()`);
assert.deepEqual(errors, []);
await fs.writeFile(`${evidence}/browser-report.json`, JSON.stringify({passed:true, result, runtimeErrors:errors, checks:['seven daily entries','Sunday minute add','Saturday calendar add to overview','calendar delete to overview','overview edit to calendar','calendar location/note edit to overview','draft switch preserves scope','published unchanged before save','save/reload precision/location/note','delete to calendar','booking retained','no duplicate IDs']}, null, 2));
console.log('Day slots headless browser behavior passed.');
await call('Browser.close'); ws.close();
