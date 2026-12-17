import { lessonDisplayLabel } from '../domain/lesson-catalog.mjs';
import { getFittingLessonOptionsForStart } from './queries.js';
import { readAppliedStudentFilters, readDraftStudentFilters } from './filter-controls.js';
import { formatLocationLabel } from '../ui/display.js';
import { studentTimeline } from './calendar-layout.mjs';
import { isStudentService, studentCoach } from "./service-data.js";
import { escapeAttribute, escapeHtml } from "../ui/safe-html.mjs";
import { coreDayEnd, coreDayStart, dayLabels, publicStudentPreviewHours, studentHasFullAccess } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { studentShowsFullDay, getStudentSelectedDate, getStudentViewMode } from "./view-state.js";
import { addDaysIso, formatDate, getCoach, minutesFromTime, startOfWeekIso, timeFromMinutes } from "../core/utils-data.js";
export function renderStudentDayAvailability(daySlots, selectedDate = getStudentSelectedDate(), { unloaded = false } = {}) {
  if (!elements.studentDayAvailability) return;

  renderStudentViewModeButtons();
  elements.studentDayAvailability.classList.toggle("is-hidden", !studentHasFullAccess || getStudentViewMode() !== "day");

  if (!studentHasFullAccess || getStudentViewMode() !== "day") {
    elements.studentDayAvailability.innerHTML = "";
    return;
  }

  const slotsByCell = daySlots.reduce((groups, slot) => {
    const key = Math.floor(minutesFromTime(slot.start) / 15) * 15;
    groups[key] = groups[key] || [];
    groups[key].push(slot);
    return groups;
  }, {});
  const rows = [];

  for (const minutes of calendarMinutes(daySlots)) {
    const cellSlots = slotsByCell[minutes] || [];
    rows.push(`<div class="calendar-time">${timeFromMinutes(minutes)}</div>`);
    rows.push(renderStudentDayAvailabilityCell(selectedDate, minutes, cellSlots));
  }

  elements.studentDayAvailability.innerHTML = `
    <section class="student-day-availability-card calendar-panel">
      <div class="student-calendar-scroll">
      <div class="student-day-calendar drag-calendar" aria-label="${formatDate(selectedDate)} 可预约时间">
        <div class="calendar-corner"></div>
        <div class="calendar-day">${formatDate(selectedDate)}</div>
        ${rows.join("")}
      </div></div>
      ${
        daySlots.length
          ? ""
          : `<p class="empty-state compact-empty">${unloaded ? "尚未取得此日期的可预约结果，请刷新查询。" : "当前选择的教练和冰场在这一天没有可预约时段。"}</p>`
      }
    </section>
  `;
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

function renderStudentDayAvailabilityCell(date, minutes, cellSlots) {
  if (!cellSlots.length) {
    return `<div class="calendar-cell student-calendar-cell has-blocked" aria-label="${formatDate(date)} ${timeFromMinutes(minutes)} 未开放"></div>`;
  }

  const { duration } = readAppliedStudentFilters() || readDraftStudentFilters();
  const cards = cellSlots.flatMap(slot => getFittingLessonOptionsForStart(slot, duration).map(lesson => {
    const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
    const end = timeFromMinutes(minutesFromTime(slot.start) + Number(lesson.duration));
    return `<button type="button" class="student-day-course" data-action="book" data-id="${escapeAttribute(slot.id)}" data-lesson-id="${escapeAttribute(lesson.id)}" data-start="${escapeAttribute(slot.start)}">
      <strong>${escapeHtml(coach.name)}</strong>
      <span>${escapeHtml(slot.start)}–${escapeHtml(end)} · ${escapeHtml(formatLocationLabel(slot.location))}</span>
      <span>${escapeHtml(lessonDisplayLabel(lesson.name, lesson.duration))}</span>
      <strong>$${escapeHtml(lesson.price)}</strong>
    </button>`;
  }));
  return `<div class="calendar-cell student-day-options has-slot">${cards.join('')}</div>`;
}

function getStudentDayAvailabilityCoachNames(cellSlots) {
  const distinct = [...new Map(cellSlots.map((slot) => [slot.coachId, slot])).values()];
  return distinct.slice(0, 3).map((slot) => (isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId)).name);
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

export function renderPublicStudentCalendar(windows) {
  const rows = windows.map(renderPublicStudentCalendarRow).join("");
  const emptyText = windows.some((window) => window.hasOpenSlot)
    ? ""
    : `<p class="public-calendar-note">未来 ${publicStudentPreviewHours} 小时内暂无公开可预约时间。登录后可以查看完整未来课表。</p>`;

  elements.studentSlots.innerHTML = `
    <section class="public-calendar-card" aria-label="公开可预约时间预览">
      <div class="public-calendar-header">
        <div>
          <p class="eyebrow">公开预览</p>
          <h3>未来 ${publicStudentPreviewHours} 小时</h3>
        </div>
        <span>不展示个人资料</span>
      </div>
      <div class="public-calendar-grid">
        <div class="public-calendar-time public-calendar-head">时间</div>
        <div class="public-calendar-status public-calendar-head">状态</div>
        ${rows}
      </div>
      ${emptyText}

    </section>
  `;
}

function renderPublicStudentCalendarRow(window) {
  return `
    <div class="public-calendar-time">
      <strong>${window.start} - ${window.end}</strong>
      <span>${formatDate(window.date)}</span>
    </div>
    <div class="public-calendar-status ${window.hasOpenSlot ? "has-public-availability" : "no-public-availability"}">
      <span>${window.hasOpenSlot ? "有可预约时间" : "暂无可预约时间"}</span>
    </div>
  `;
}

export function renderFullStudentCalendar(weekStart, availableSlots, { unloaded = false } = {}) {
  const slotsByCell = availableSlots.reduce((groups, slot) => {
    const key = `${slot.date}|${Math.floor(minutesFromTime(slot.start) / 15) * 15}`;
    groups[key] = groups[key] || [];
    groups[key].push(slot);
    return groups;
  }, {});
  const weekEnd = addDaysIso(weekStart, 6);
  const rows = [];

  for (const minutes of calendarMinutes(availableSlots)) {
    rows.push(`<div class="calendar-time">${timeFromMinutes(minutes)}</div>`);
    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      const date = addDaysIso(weekStart, dayIndex);
      const cellSlots = slotsByCell[`${date}|${minutes}`] || [];
      rows.push(renderStudentCalendarCell(date, minutes, cellSlots));
    }
  }

  const hasOpenSlots = availableSlots.length > 0;
  elements.studentSlots.innerHTML = `
    <section class="student-calendar-card calendar-panel" aria-label="学生可预约周历">
      <div class="student-calendar-scroll">
        <div class="student-booking-calendar drag-calendar">
          <div class="calendar-corner"></div>
          ${dayLabels
            .map((label, index) => {
              const date = addDaysIso(weekStart, index);
              return `<div class="calendar-day">${["周一", "周二", "周三", "周四", "周五", "周六", "周日"][index]}<span>${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}</span></div>`;
            })
            .join("")}
          ${rows.join("")}
        </div>
      </div>
      ${
        hasOpenSlots
          ? ""
          : `<p class="empty-state">${unloaded ? "尚未取得此日期的可预约结果，请刷新查询。" : "当前筛选条件下没有可预约滑冰时间。可以换一周或选择全部教练。"}</p>`
      }
    </section>
  `;
}

function renderStudentCalendarCell(date, minutes, cellSlots) {
  if (!cellSlots.length) {
    return `<div class="calendar-cell student-calendar-cell has-blocked" aria-label="${formatDate(date)} ${timeFromMinutes(minutes)} 未开放"></div>`;
  }

  const starts = [...new Set(cellSlots.map(slot => slot.start))].sort();
  return `<div class="calendar-cell student-calendar-cell has-slot" style="grid-template-columns:repeat(${starts.length},minmax(0,1fr))">${starts.map(start => {
    const slots = cellSlots.filter(slot => slot.start === start);
    const count = new Set(slots.map(slot => slot.coachId)).size;
    const names = getStudentDayAvailabilityCoachNames(slots).join('、');
    const label = `${start} · ${names} · ${count} 位教练可预约，选择课程`;
    return `<button class="student-time-option availability-${getStudentAvailabilityLevel(count)}" type="button" data-action="choose-time" data-start="${escapeAttribute(start)}" data-ids="${escapeAttribute(slots.map(slot => slot.id).join(','))}" aria-label="${escapeAttribute(label)}" title="${escapeAttribute(label)}"><span class="student-available-start"><strong>${escapeHtml(start)}</strong><small>${count > 1 ? `${count} 位教练 · 选择课程` : escapeHtml(names)}</small></span></button>`;
  }).join('')}</div>`;
}

function getStudentAvailabilityLevel(count) {
  if (count >= 3) return "high";
  if (count === 2) return "medium";
  return "low";
}

function calendarMinutes(slots) {
  return studentTimeline(slots, { start: minutesFromTime(coreDayStart), end: minutesFromTime(coreDayEnd), step: 15, fullDay: studentShowsFullDay() }).ticks;
}
