import { bookingLocationStyle, renderBookingListTime, renderBookingListLocation, renderBookingListDate } from '../ui/booking-list.js';
import { studentTimeline, layoutStudentEvents } from './calendar-layout.mjs';
import { studentHasFullAccess } from '../core/config.js';
import { studentElements as elements } from '../dom/student-elements.js';
import { formatLocationLabel } from '../ui/display.js';
import { escapeHtml as h, escapeAttribute as a } from '../ui/safe-html.mjs';
import { formatDate, addDaysIso, timeFromMinutes } from '../core/utils-data.js';
import { readStudentHistoryState } from './history-state.js';
import { readStudentHistoryModel } from './history-query.js';

export function renderStudentOwnBookings() {
  if (!elements.studentOwnBookings) return;
  if (elements.studentHistoryControls) elements.studentHistoryControls.hidden = !studentHasFullAccess;
  if (!studentHasFullAccess) {
    elements.studentOwnBookings.innerHTML = '<p class="empty-state">登录后可查看自己的预约记录。</p><a class="primary-button public-login-link" href="login/index.html">登录 / 注册</a>'; return;
  }
  const model = readStudentHistoryModel(readStudentHistoryState());
  elements.studentHistoryStatus.value = model.status; elements.studentHistoryRange.value = model.range; elements.studentHistoryDate.value = model.date;
  elements.studentHistoryControls.querySelectorAll('[data-history-view]').forEach(button => {
    const selected = button.dataset.historyView === model.view;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const calendar = model.view === 'calendar';
  elements.studentHistoryCalendarNavigation.hidden = !calendar;
  elements.studentHistoryControls.querySelectorAll('[data-history-list-control]').forEach(control => { control.hidden = calendar; });
  elements.studentHistoryControls.querySelectorAll('[data-history-week-control]').forEach(control => { control.hidden = calendar || model.range !== 'week'; });
  const end = addDaysIso(model.week, 6);
  const label = (date, year = true) => `${year ? Number(date.slice(0, 4)) + '年' : ''}${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  elements.studentHistoryWeekTitle.textContent = `${label(model.week)}–${label(end, model.week.slice(0, 4) !== end.slice(0, 4))}`;
  elements.studentHistorySummary.textContent = calendar ? `本周 ${model.rows.length} 条 · 筛选共 ${model.total} 条预约` : `${model.range === 'week' ? formatDate(model.week) + ' 至 ' + formatDate(addDaysIso(model.week, 6)) : '全部日期'} · ${model.total} 条预约`;

  const body = model.view === 'calendar' ? renderHistoryCalendar(model) : renderHistoryList(model.rows);
  elements.studentOwnBookings.innerHTML = body + (!calendar && model.pages > 1 ? `<div class="student-history-pagination"><button type="button" class="ghost-button" data-history-page="${model.page - 1}" ${model.page === 0 ? 'disabled' : ''}>上一页</button><span>第 ${model.page + 1} / ${model.pages} 页</span><button type="button" class="ghost-button" data-history-page="${model.page + 1}" ${model.page + 1 >= model.pages ? 'disabled' : ''}>下一页</button></div>` : '');
}
function actions(row) {
  if (!row.editable) return '';
  const id = a(row.slot.id);
  return `<button class="ghost-button" type="button" data-action="modify-student-booking" data-id="${id}">修改</button>${row.service ? `<button class="ghost-button" type="button" data-action="student-reschedule" data-id="${id}">普通改期</button><button class="ghost-button" type="button" data-action="student-negotiate" data-id="${id}">申请调整</button>` : ''}${row.cancellable ? `<button class="danger-button" type="button" data-action="cancel-student-booking" data-id="${id}">取消</button>` : ''}`;
}
export function renderStudentHistoryCard(row) {
  const slot = row.slot;
  const tone = row.category === 'cancelled' ? 'cancelled' : row.category === 'completed' ? 'ended' : 'success';
  const hasPrice = slot.lessonPrice !== null && slot.lessonPrice !== undefined && slot.lessonPrice !== '' && Number.isFinite(Number(slot.lessonPrice));
  const price = hasPrice ? `$${Number(slot.lessonPrice).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '价格暂未提供';
  return `<article class="student-mini-booking booking-list-card ${row.category === 'completed' ? 'is-past' : ''}" data-booking-id="${a(slot.id)}" data-booking-status="${a(row.category)}" style="${a(bookingLocationStyle(slot.location))}">
    ${renderBookingListTime(slot)}
    <div class="booking-list-info">
      <div class="booking-list-person"><h4>${h(row.coach)}</h4><span class="booking-list-status" data-status-tone="${tone}">${h(row.statusLabel)}</span></div>
      <p class="booking-list-attendee"><span>上课人</span><span class="booking-list-attendee-name">${h(slot.student?.name || '未填写')}</span></p>
      <p class="booking-list-location">${renderBookingListLocation(slot.location)}</p>
      <p class="booking-list-course"><span>课程</span>${h(slot.lessonName || '课程')}</p>
      ${slot.student?.note ? `<p class="booking-list-note"><span>预约备注：</span>${h(slot.student.note)}</p>` : ''}
    </div>
    <div class="student-mini-booking-actions booking-list-actions"><span class="booking-list-price">${h(price)}</span>${actions(row)}</div>
  </article>`;
}
function renderHistoryList(rows) {
  if (!rows.length) return '<p class="empty-state">当前筛选下没有预约。</p>';
  const dates = [...new Set(rows.map(row => row.slot.date))].sort();
  return dates.map(date => `<section class="student-booking-section"><div class="student-booking-section-heading booking-list-date-heading"><h4>${renderBookingListDate(date)}</h4><span>${rows.filter(row => row.slot.date === date).length} 节</span></div><div class="student-mini-list-group">${rows.filter(row => row.slot.date === date).map(row => renderStudentHistoryCard(row)).join('')}</div></section>`).join('');
}
function renderHistoryCalendar(model) {
  const week = model.week, rows = model.rows;
  const timeline = studentTimeline(rows.map(row => row.slot));
  const cells = timeline.ticks.map(minute => {
    const position = `grid-row:${minute - timeline.start + 2} / span 30;`;
    return `<div class="calendar-time" style="${position}grid-column:1">${timeFromMinutes(minute)}</div>` + Array.from({ length: 7 }, (_, day) => `<div class="calendar-cell student-history-cell" style="${position}grid-column:${day + 2}"></div>`).join('');
  }).join('');
  const events = layoutStudentEvents(rows, timeline.start).map(({ row, offset, duration, lane, lanes }) => {
    const day = Array.from({ length: 7 }, (_, i) => addDaysIso(week, i)).indexOf(row.slot.date);
    const label = `${row.slot.start}–${row.slot.end} · ${row.coach} · ${row.statusLabel} · 查看详情`;
    return `<button type="button" class="student-history-event ${row.editable ? '' : 'is-completed'} ${duration < 20 ? 'is-short' : ''}" data-history-details="${a(row.slot.id)}" data-booking-id="${a(row.slot.id)}" data-booking-status="${row.category}" aria-label="${a(label)}" title="${a(label)}" style="grid-column:${day + 2};grid-row:${offset + 2} / span ${duration};width:${100 / lanes}%;margin-left:${lane * 100 / lanes}%"><span class="student-history-event-copy"><strong>${h(row.slot.start)}–${h(row.slot.end)}</strong><span>${h(row.coach)} · ${h(formatLocationLabel(row.slot.location))}</span><small>${h(row.statusLabel)}</small></span><span class="student-history-event-more" aria-hidden="true">›</span></button>`;
  }).join('');
  return `<section class="student-history-week-calendar" aria-labelledby="studentHistoryWeekTitle"><div class="student-history-calendar drag-calendar" style="grid-template-rows:56px repeat(${timeline.end - timeline.start},2px)"><div class="calendar-corner" style="grid-column:1;grid-row:1"></div>${['一','二','三','四','五','六','日'].map((day, index) => `<div class="calendar-day" style="grid-column:${index + 2};grid-row:1">周${day}<span>${h(formatDate(addDaysIso(week, index)))}</span></div>`).join('')}${cells}${events}</div></section>`;
}
