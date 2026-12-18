import { lessonDisplayLabel } from '../domain/lesson-catalog.mjs';
import { getFittingLessonOptionsForStart } from './queries.js';
import { readAppliedStudentFilters, readDraftStudentFilters } from './filter-controls.js';
import { formatLocationLabel } from '../ui/display.js';
import { studentTimeline } from './calendar-layout.mjs';
import { isStudentService, studentCoach } from "./service-data.js";
import { h, Fragment, renderInto, unmountFrom } from "../ui/react.js";
import { coreDayEnd, coreDayStart, dayLabels, publicStudentPreviewHours, studentHasFullAccess } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { studentShowsFullDay, getStudentSelectedDate, getStudentViewMode } from "./view-state.js";
import { addDaysIso, formatDate, getCoach, minutesFromTime, startOfWeekIso, timeFromMinutes } from "../core/utils-data.js";
const emptyText = '尚未取得此日期的可预约结果，请刷新查询。';
const div = (className, ...children) => h('div', { className }, ...children);
function blocked(date, minutes) { return h('div', { className: 'calendar-cell student-calendar-cell has-blocked', 'aria-label': `${formatDate(date)} ${timeFromMinutes(minutes)} 未开放` }); }
function DayCell({ date, minutes, slots }) {
  if (!slots.length) return blocked(date, minutes);
  const { duration } = readAppliedStudentFilters() || readDraftStudentFilters();
  return div('calendar-cell student-day-options has-slot', ...slots.flatMap(slot => getFittingLessonOptionsForStart(slot, duration).map(lesson => {
    const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
    const end = timeFromMinutes(minutesFromTime(slot.start) + Number(lesson.duration));
    return h('button', { key: `${slot.id}|${lesson.id}`, type: 'button', className: 'student-day-course', 'data-action': 'book', 'data-id': slot.id, 'data-lesson-id': lesson.id, 'data-start': slot.start },
      h('strong', null, coach.name), h('span', null, `${slot.start}–${end} · ${formatLocationLabel(slot.location)}`), h('span', null, lessonDisplayLabel(lesson.name, lesson.duration)), h('strong', null, `$${lesson.price}`));
  })));
}
export function renderStudentDayAvailability(daySlots, selectedDate = getStudentSelectedDate(), { unloaded = false } = {}) {
  if (!elements.studentDayAvailability) return;
  renderStudentViewModeButtons();
  const visible = studentHasFullAccess && getStudentViewMode() === 'day';
  elements.studentDayAvailability.classList.toggle('is-hidden', !visible);
  if (!visible) { renderInto(elements.studentDayAvailability, null); return; }
  const cells = new Map();
  for (const slot of daySlots) { const minute = Math.floor(minutesFromTime(slot.start) / 15) * 15; if (!cells.has(minute)) cells.set(minute, []); cells.get(minute).push(slot); }
  renderInto(elements.studentDayAvailability, h('section', { className: 'student-day-availability-card calendar-panel' },
    div('student-calendar-scroll', h('div', { className: 'student-day-calendar drag-calendar', 'aria-label': `${formatDate(selectedDate)} 可预约时间` }, div('calendar-corner'), div('calendar-day', formatDate(selectedDate)),
      calendarMinutes(daySlots).map(minutes => h(Fragment, { key: minutes }, div('calendar-time', timeFromMinutes(minutes)), h(DayCell, { date: selectedDate, minutes, slots: cells.get(minutes) || [] }))))),
    !daySlots.length && h('p', { className: 'empty-state compact-empty' }, unloaded ? emptyText : '当前选择的教练和冰场在这一天没有可预约时段。')));
}
export function renderStudentViewModeButtons() {
  elements.studentCalendarToolbar?.querySelectorAll('[data-action="student-show-all-day"]').forEach(button => {
    button.textContent = studentShowsFullDay() ? "收起全天" : "显示全天";
    button.setAttribute('aria-pressed', String(studentShowsFullDay()));
  });
  elements.studentCalendarToolbar?.querySelectorAll('[data-action="student-week"]').forEach(button => {
    button.setAttribute('aria-label', `${Number(button.dataset.offset) < 0 ? '上一' : '下一'}${getStudentViewMode() === 'day' ? '天' : '周'}`);
  });
  elements.studentViewModeButtons?.forEach((button) => {
    const isActive = button.dataset.viewMode === getStudentViewMode();
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

export function renderStudentViewDateRange(selectedDate, weekStart = startOfWeekIso(selectedDate)) {
  if (!elements.studentViewDateRange) return;
  const label = (date, year = true) => `${year ? Number(date.slice(0, 4)) + '年' : ''}${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  const weekEnd = addDaysIso(weekStart, 6);
  elements.studentViewDateRange.textContent = getStudentViewMode() === "week"
    ? `${label(weekStart)}–${label(weekEnd, weekStart.slice(0, 4) !== weekEnd.slice(0, 4))}`
    : label(selectedDate);
}

export function renderStudentAccessState() {
  if (elements.studentSpecialRequests) elements.studentSpecialRequests.hidden = !studentHasFullAccess;
  if (elements.multiCoachRequestTargets) elements.multiCoachRequestTargets.disabled = !isStudentService();
  if (elements.studentControls) {
    elements.studentControls.classList.toggle("is-hidden", !studentHasFullAccess);
    if (elements.studentCalendarToolbar) elements.studentCalendarToolbar.hidden = !studentHasFullAccess;
  }
  if (elements.studentLoginPrompt) {
    elements.studentLoginPrompt.classList.toggle("is-hidden", studentHasFullAccess);
  }
  if (elements.studentAccessMessage) {
    elements.studentAccessMessage.textContent = studentHasFullAccess
      ? ""
      : `公开预览：只显示未来 ${publicStudentPreviewHours} 小时内是否有可预约时间，不显示教练、场馆和价格。`;
  }
}


function PublicRow({ window }) {
  return h(Fragment, null, div('public-calendar-time', h('strong', null, `${window.start} - ${window.end}`), h('span', null, formatDate(window.date))),
    div(`public-calendar-status ${window.hasOpenSlot ? 'has-public-availability' : 'no-public-availability'}`, h('span', null, window.hasOpenSlot ? '有可预约时间' : '暂无可预约时间')));
}
export function renderPublicStudentCalendar(windows) {
  renderInto(elements.studentSlots, h('section', { className: 'public-calendar-card', 'aria-label': '公开可预约时间预览' },
    div('public-calendar-header', div('', h('p', { className: 'eyebrow' }, '公开预览'), h('h3', null, `未来 ${publicStudentPreviewHours} 小时`)), h('span', null, '不展示个人资料')),
    div('public-calendar-grid', div('public-calendar-time public-calendar-head', '时间'), div('public-calendar-status public-calendar-head', '状态'), ...windows.map((window, index) => h(PublicRow, { key: index, window }))),
    !windows.some(window => window.hasOpenSlot) && h('p', { className: 'public-calendar-note' }, `未来 ${publicStudentPreviewHours} 小时内暂无公开可预约时间。登录后可以查看完整未来课表。`)));
}
function WeekCell({ date, minutes, slots }) {
  if (!slots.length) return blocked(date, minutes);
  const starts = [...new Set(slots.map(slot => slot.start))].sort();
  return h('div', { className: 'calendar-cell student-calendar-cell has-slot', style: { gridTemplateColumns: `repeat(${starts.length},minmax(0,1fr))` } }, starts.map(start => {
    const matching = slots.filter(slot => slot.start === start);
    const count = new Set(matching.map(slot => slot.coachId)).size;
    const names = [...new Map(matching.map(slot => [slot.coachId, slot])).values()].slice(0, 3).map(slot => (isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId)).name).join('、');
    const label = `${start} · ${names} · ${count} 位教练可预约，选择课程`;
    return h('button', { key: start, className: `student-time-option availability-${getStudentAvailabilityLevel(count)}`, type: 'button', 'data-action': 'choose-time', 'data-start': start, 'data-ids': matching.map(slot => slot.id).join(','), 'aria-label': label, title: label },
      h('span', { className: 'student-available-start' }, h('strong', null, start), h('small', null, count > 1 ? `${count} 位教练 · 选择课程` : names)));
  }));
}
export function renderFullStudentCalendar(weekStart, availableSlots, { unloaded = false } = {}) {
  const cells = new Map();
  for (const slot of availableSlots) { const key = `${slot.date}|${Math.floor(minutesFromTime(slot.start) / 15) * 15}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(slot); }
  renderInto(elements.studentSlots, h('section', { className: 'student-calendar-card calendar-panel', 'aria-label': '学生可预约周历' },
    div('student-calendar-scroll', div('student-booking-calendar drag-calendar', div('calendar-corner'),
      ...dayLabels.map((_, index) => { const date = addDaysIso(weekStart, index); return h('div', { key: date, className: 'calendar-day' }, ['周一','周二','周三','周四','周五','周六','周日'][index], h('span', null, `${Number(date.slice(5,7))}/${Number(date.slice(8,10))}`)); }),
      ...calendarMinutes(availableSlots).map(minutes => h(Fragment, { key: minutes }, div('calendar-time', timeFromMinutes(minutes)), ...Array.from({ length: 7 }, (_, index) => { const date = addDaysIso(weekStart, index); return h(WeekCell, { key: date, date, minutes, slots: cells.get(`${date}|${minutes}`) || [] }); }))))),
    !availableSlots.length && h('p', { className: 'empty-state' }, unloaded ? emptyText : '当前筛选条件下没有可预约滑冰时间。可以换一周或选择全部教练。')));
}
function getStudentAvailabilityLevel(count) {
  if (count >= 3) return "high";
  if (count === 2) return "medium";
  return "low";
}

function calendarMinutes(slots) {
  return studentTimeline(slots, { start: minutesFromTime(coreDayStart), end: minutesFromTime(coreDayEnd), step: 15, fullDay: studentShowsFullDay() }).ticks;
}

export function disposeStudentCalendarViews() { for (const node of [elements.studentSlots, elements.studentDayAvailability]) if (node) unmountFrom(node); }
