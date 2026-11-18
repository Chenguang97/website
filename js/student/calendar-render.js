import { isStudentService, studentCoach } from "./service-data.js";
import { escapeAttribute, escapeHtml } from "../ui/safe-html.mjs";
import { getStudentDateDraft } from "./view-state.js";
import { calendarStep, coreDayEnd, coreDayStart, dayLabels, publicStudentPreviewHours, studentHasFullAccess } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { getStudentSelectedDate, getStudentViewMode } from "./view-state.js";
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
    const key = minutesFromTime(slot.start);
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
      <div class="student-day-availability-heading">
        <div>
          <p class="eyebrow">所选日期 availability</p>
          <h3>${formatDate(selectedDate)}</h3>
        </div>
        <span>${daySlots.length} 个可预约时段</span>
      </div>
      <div class="calendar-legend student-calendar-legend" aria-label="所选日期预约日历图例">
        <span><i class="student-availability-swatch low"></i>可约教练少</span>
        <span><i class="student-availability-swatch medium"></i>可约教练中等</span>
        <span><i class="student-availability-swatch high"></i>可约教练多</span>
        <span><i class="legend-dot blocked"></i>未开放</span>
      </div>
      <div class="student-day-calendar drag-calendar" aria-label="${formatDate(selectedDate)} 可预约时间">
        <div class="calendar-corner"></div>
        <div class="calendar-day">Availability</div>
        ${rows.join("")}
      </div>
      ${
        daySlots.length
          ? ""
          : `<p class="empty-state compact-empty">${unloaded ? "尚未取得此日期的可预约结果，请刷新查询。" : "当前选择的教练和冰场在这一天没有可预约时段。"}</p>`
      }
    </section>
  `;
}

export function renderStudentViewModeButtons() {
  elements.studentViewModeButtons?.forEach((button) => {
    const isActive = button.dataset.viewMode === getStudentViewMode();
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

export function renderStudentViewDateRange(selectedDate, weekStart = startOfWeekIso(selectedDate)) {
  if (!elements.studentViewDateRange) return;
  const text = getStudentViewMode() === "week"
    ? `${formatDate(weekStart)} - ${formatDate(addDaysIso(weekStart, 6))}`
    : formatDate(selectedDate);
  elements.studentViewDateRange.textContent = text;
}

export function renderStudentDatePendingState() {
  if (!elements.studentDateFilter) return;
  const hasPendingDate = Boolean(getStudentSelectedDate() && getStudentDateDraft() && getStudentDateDraft() !== getStudentSelectedDate());
  elements.studentPendingDateMessage?.classList.toggle("is-hidden", !hasPendingDate);
  elements.studentDateActions?.classList.toggle("is-hidden", !hasPendingDate);
}

function renderStudentDayAvailabilityCell(date, minutes, cellSlots) {
  if (!cellSlots.length) {
    return `<div class="calendar-cell student-calendar-cell has-blocked" aria-label="${formatDate(date)} ${timeFromMinutes(minutes)} 未开放"></div>`;
  }

  const slotIds = cellSlots.map((slot) => slot.id).join(",");
  const count = isStudentService() ? new Set(cellSlots.map((slot) => slot.coachId)).size : cellSlots.length;
  const availabilityLevel = getStudentAvailabilityLevel(count);
  const visibleCoachNames = getStudentDayAvailabilityCoachNames(cellSlots);
  const extraCount = count - visibleCoachNames.length;
  const coachCountLabel = `${count} coach${count === 1 ? "" : "es"} available`;
  return `
    <div class="calendar-cell student-calendar-cell has-slot availability-${availabilityLevel}">
      <button class="student-time-option" type="button" data-action="choose-time" data-ids="${escapeAttribute(slotIds)}" title="${count} 位教练可预约">
        <span class="student-day-calendar-summary">
          <strong>${coachCountLabel}</strong>
          <small>· ${visibleCoachNames.map(escapeHtml).join(" · ")}${extraCount > 0 ? ` · +${extraCount} more` : ""}</small>
        </span>
      </button>
    </div>
  `;
}

function getStudentDayAvailabilityCoachNames(cellSlots) {
  const distinct = isStudentService() ? [...new Map(cellSlots.map((slot) => [slot.coachId, slot])).values()] : cellSlots;
  return distinct.slice(0, 3).map((slot) => (isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId)).name);
}

export function renderStudentAccessState() {
  if (elements.studentControls) {
    elements.studentControls.classList.toggle("is-hidden", !studentHasFullAccess);
  }
  if (elements.studentLoginPrompt) {
    elements.studentLoginPrompt.classList.toggle("is-hidden", studentHasFullAccess);
  }
  if (elements.studentAccessMessage) {
    elements.studentAccessMessage.textContent = studentHasFullAccess
      ? "已登录：可查看完整教练、场馆、价格和预约信息。"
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
        <span>弱化数据</span>
      </div>
      <div class="public-calendar-grid">
        <div class="public-calendar-time public-calendar-head">时间</div>
        <div class="public-calendar-status public-calendar-head">状态</div>
        ${rows}
      </div>
      ${emptyText}
      <a class="ghost-button public-login-link" href="login/index.html">登录 / 注册查看完整时间表</a>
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
    const key = `${slot.date}|${minutesFromTime(slot.start)}`;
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
      <div class="panel-heading compact-heading student-calendar-header">
        <div>
          <p class="eyebrow">预约日历</p>
          <h3>${formatDate(weekStart)} - ${formatDate(weekEnd)}</h3>
        </div>
      </div>
      <div class="calendar-legend student-calendar-legend" aria-label="学生预约日历图例">
        <span><i class="student-availability-swatch low"></i>空档少</span>
        <span><i class="student-availability-swatch medium"></i>空档中等</span>
        <span><i class="student-availability-swatch high"></i>空档多</span>
        <span><i class="legend-dot blocked"></i>未开放</span>
      </div>
      <div class="calendar-week-frame">
        <button class="calendar-side-arrow" type="button" data-action="student-week" data-offset="-7" aria-label="上一周">‹</button>
        <div class="student-booking-calendar drag-calendar">
          <div class="calendar-corner"></div>
          ${dayLabels
            .map((label, index) => {
              const date = addDaysIso(weekStart, index);
              return `<div class="calendar-day">${label}<span>${formatDate(date)}</span></div>`;
            })
            .join("")}
          ${rows.join("")}
        </div>
        <button class="calendar-side-arrow" type="button" data-action="student-week" data-offset="7" aria-label="下一周">›</button>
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

  const slotIds = cellSlots.map((slot) => slot.id).join(",");
  const count = isStudentService() ? new Set(cellSlots.map((slot) => slot.coachId)).size : cellSlots.length;
  const availabilityLevel = getStudentAvailabilityLevel(count);
  return `
    <div class="calendar-cell student-calendar-cell has-slot availability-${availabilityLevel}">
      <button class="student-time-option" type="button" data-action="choose-time" data-ids="${escapeAttribute(slotIds)}" title="${count} 位教练可预约">
        <span class="visually-hidden">${count} 位教练可预约</span>
      </button>
    </div>
  `;
}

function getStudentAvailabilityLevel(count) {
  if (count >= 3) return "high";
  if (count === 2) return "medium";
  return "low";
}

function calendarMinutes(slots) {
  const times = new Set();
  for (let minutes = minutesFromTime(coreDayStart); minutes < minutesFromTime(coreDayEnd); minutes += calendarStep) times.add(minutes);
  if (isStudentService()) for (const slot of slots) times.add(minutesFromTime(slot.start));
  return [...times].sort((a, b) => a - b);
}
