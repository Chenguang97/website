import { lessonDisplayName } from '../domain/lesson-catalog.mjs';
import { bookingLocationProperties, BookingListTime, BookingListLocation, BookingListDate } from '../ui/booking-list.js';
import { studentTimeline, layoutStudentEvents } from './calendar-layout.mjs';
import { studentHasFullAccess } from '../core/config.js';
import { studentElements as elements } from '../dom/student-elements.js';
import { formatLocationLabel } from '../ui/display.js';
import { h, Fragment } from '../ui/react.js';
import { renderInto, unmountFrom } from './react-view-lifecycle.js';
import { formatDate, addDaysIso, timeFromMinutes } from '../core/utils-data.js';
import { readStudentHistoryState } from './history-state.js';
import { readStudentHistoryModel } from './history-query.js';
import { BookingChangeLog } from '../ui/booking-change-log.mjs';
import { captureProductClock } from '../core/product-clock.js';
import { productClient } from '../service/runtime.js';

export function renderStudentOwnBookings() {
  if (!elements.studentOwnBookings) return;
  if (elements.studentHistoryControls) elements.studentHistoryControls.hidden = !studentHasFullAccess;
  elements.studentHistoryCalendarNavigation.hidden = !studentHasFullAccess;
  if (!studentHasFullAccess) {
    renderInto(elements.studentOwnBookings, h(Fragment, null, h('p', { className: 'empty-state' }, '登录后可查看自己的预约记录。'), h('a', { className: 'primary-button public-login-link', href: 'login/index.html' }, '登录 / 注册'))); return;
  }
  const model = readStudentHistoryModel(readStudentHistoryState());
  elements.studentHistoryStatus.value = model.status;
  elements.studentHistoryControls.querySelectorAll('[data-history-view]').forEach(button => {
    const selected = button.dataset.historyView === model.view;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const end = addDaysIso(model.week, 6);
  const label = (date, year = true) => `${year ? Number(date.slice(0, 4)) + '年' : ''}${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  elements.studentHistoryWeekTitle.textContent = `${label(model.week)}–${label(end, model.week.slice(0, 4) !== end.slice(0, 4))}`;
  elements.studentHistorySummary.textContent = `本周 ${model.rows.length} 条预约`;
  if (elements.studentHistoryLater) { elements.studentHistoryLater.textContent = model.laterUpcoming ? `之后几周还有 ${model.laterUpcoming} 条未结束预约，可用 › 查看。` : ''; elements.studentHistoryLater.hidden = !model.laterUpcoming; }

  const body = model.view === 'calendar' ? renderHistoryCalendar(model) : renderHistoryList(model.rows);
  renderInto(elements.studentOwnBookings, body);
}
function actions(row) {
  if (!row.editable) return null;
  const button = (action, text, danger = false) => h('button', { type: 'button', className: danger ? 'danger-button' : 'ghost-button', 'data-action': action, 'data-id': row.slot.id }, text);
  return h(Fragment, null, button('modify-student-booking', '修改'), row.service && h(Fragment, null, button('student-reschedule', '普通改期'), button('student-negotiate', '申请调整')),
    row.cancellable ? button('cancel-student-booking', '取消', true) : row.cancelNote ? h('small', { className: 'student-cancel-note' }, row.cancelNote) : null);
}
function changeLog(slot) {
  if (!slot.changeLog?.length) return null;
  let timeZone; try { timeZone = captureProductClock().timeZone; } catch { timeZone = undefined; }
  return h(BookingChangeLog, { log: slot.changeLog, viewerId: productClient.readSession()?.user?.id || null, timeZone });
}
export function renderStudentHistoryCard(row) {
  const slot = row.slot;
  const tone = row.category === 'cancelled' ? 'cancelled' : row.category === 'completed' ? 'ended' : 'success';
  const hasPrice = slot.lessonPrice !== null && slot.lessonPrice !== undefined && slot.lessonPrice !== '' && Number.isFinite(Number(slot.lessonPrice));
  const price = hasPrice ? `$${Number(slot.lessonPrice).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '价格暂未提供';
  return h('article', { className: `student-mini-booking booking-list-card ${row.category === 'completed' ? 'is-past' : ''}`, 'data-booking-id': slot.id, 'data-booking-status': row.category, style: bookingLocationProperties(slot.location) },
    h(BookingListTime, { slot }), h('div', { className: 'booking-list-info' },
      h('div', { className: 'booking-list-person' }, h('h4', null, row.coach), h('span', { className: 'booking-list-status', 'data-status-tone': tone }, row.statusLabel)),
      h('p', { className: 'booking-list-attendee' }, h('span', null, '上课人'), h('span', { className: 'booking-list-attendee-name' }, slot.student?.name || '未填写')),
      h('p', { className: 'booking-list-location' }, h(BookingListLocation, { location: slot.location })),
      h('p', { className: 'booking-list-course' }, h('span', null, '课程'), lessonDisplayName(slot.lessonName, '课程')),
      slot.student?.note && h('p', { className: 'booking-list-note' }, h('span', null, '预约备注：'), slot.student.note), changeLog(slot)),
    h('div', { className: 'student-mini-booking-actions booking-list-actions' }, h('span', { className: 'booking-list-price' }, price), actions(row)));
}
function renderHistoryList(rows) {
  if (!rows.length) return h('p', { className: 'empty-state' }, '当前筛选下没有预约。');
  return [...new Set(rows.map(row => row.slot.date))].sort().map(date => h('section', { key: date, className: 'student-booking-section' },
    h('div', { className: 'student-booking-section-heading booking-list-date-heading' }, h('h4', null, h(BookingListDate, { date })), h('span', null, `${rows.filter(row => row.slot.date === date).length} 节`)),
    h('div', { className: 'student-mini-list-group' }, rows.filter(row => row.slot.date === date).map(row => h(Fragment, { key: row.slot.id }, renderStudentHistoryCard(row))))));
}
function renderHistoryCalendar(model) {
  const week = model.week, rows = model.rows, timeline = studentTimeline(rows.map(row => row.slot));
  const cells = timeline.ticks.map(minute => h(Fragment, { key: minute },
    h('div', { className: 'calendar-time', style: { gridRow: `${minute - timeline.start + 2} / span 30`, gridColumn: 1 } }, timeFromMinutes(minute)),
    ...Array.from({ length: 7 }, (_, day) => h('div', { key: day, className: 'calendar-cell student-history-cell', style: { gridRow: `${minute - timeline.start + 2} / span 30`, gridColumn: day + 2 } }))));
  const events = layoutStudentEvents(rows, timeline.start).map(({ row, offset, duration, lane, lanes }) => {
    const day = Array.from({ length: 7 }, (_, i) => addDaysIso(week, i)).indexOf(row.slot.date);
    const label = `${row.slot.start}–${row.slot.end} · ${row.coach} · ${row.statusLabel} · 查看详情`;
    return h('button', { key: row.slot.id, type: 'button', className: `student-history-event ${row.editable ? '' : 'is-completed'} ${duration < 20 ? 'is-short' : ''}`, 'data-history-details': row.slot.id, 'data-booking-id': row.slot.id, 'data-booking-status': row.category, 'aria-label': label, title: label,
      style: { gridColumn: day + 2, gridRow: `${offset + 2} / span ${duration}`, width: `${100 / lanes}%`, marginLeft: `${lane * 100 / lanes}%` } },
      h('span', { className: 'student-history-event-copy' }, h('strong', null, `${row.slot.start}–${row.slot.end}`), h('span', null, `${row.coach} · ${formatLocationLabel(row.slot.location)}`), h('small', null, row.statusLabel)), h('span', { className: 'student-history-event-more', 'aria-hidden': true }, '›'));
  });
  return h('section', { className: 'student-history-week-calendar', 'aria-labelledby': 'studentHistoryWeekTitle' }, h('div', { className: 'student-history-calendar drag-calendar', style: { gridTemplateRows: `56px repeat(${timeline.end - timeline.start},2px)` } },
    h('div', { className: 'calendar-corner', style: { gridColumn: 1, gridRow: 1 } }), ...['一','二','三','四','五','六','日'].map((day, index) => h('div', { key: day, className: 'calendar-day', style: { gridColumn: index + 2, gridRow: 1 } }, `周${day}`, h('span', null, formatDate(addDaysIso(week, index))))), ...cells, ...events));
}
export function disposeStudentHistoryView() { if (elements.studentOwnBookings) unmountFrom(elements.studentOwnBookings); }
