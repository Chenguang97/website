import { bookingLocationStyle, renderBookingListTime, renderBookingListLocation, renderBookingListDate } from '../../ui/booking-list.js';
import { captureCoachBookingReadModel } from "./read-model.js";
import { renderCoachBookingStudentPicker } from "./student-picker.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { escapeHtml } from "../../ui/safe-html.mjs";
import { minutesFromTime } from "../../core/utils-data.js";
function renderCoachSlots(model = captureCoachBookingReadModel()) {
  renderCoachBookingStudentPicker(model.students);
  const isHistory = model.period === "past";
  elements.coachAppointmentsListContent.hidden = false;
  elements.coachAppointmentRecordsHeading.hidden = !isHistory;
  const visible = model.bookings;
  elements.coachBookingPeriods.forEach((button) => {
    const active = button.dataset.coachBookingPeriod === model.period;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (elements.coachBookingListSummary) {
    elements.coachBookingListSummary.textContent = `共 ${visible.length} 节预约`;
  }
  if (elements.coachBookingListSort) elements.coachBookingListSort.textContent = isHistory ? "按上课时间从新到旧" : "按上课时间由近到远";
  if (!visible.length) {
    elements.coachSlots.innerHTML = `<div class="empty-state coach-booking-empty"><strong>${model.hasStudentFilter ? "所选学生暂无" : "暂无"}${isHistory ? "课程历史记录" : "即将上课的预约"}</strong><p>列表包含所有周的预约。</p></div>`;
    return;
  }
  elements.coachSlots.innerHTML = model.groups.map(group => renderCoachBookingDateGroup(group, model)).join("");
}

function renderCoachBookingDateGroup(group, model) {
  const text = escapeHtml;
  return `
    <section class="coach-booking-date-group" data-booking-date="${text(group.date)}">
      <div class="coach-booking-date-heading booking-list-date-heading">${renderBookingListDate(group.date)}<span>${group.slots.length} 节</span></div>
      <div class="coach-booking-date-list">${group.slots.map(slot => renderCoachBookingCard(slot, model)).join("")}</div>
    </section>`;
}
function formatCoachBookingLesson(slot, duration) {
  const lessonName = String(slot.lessonName || "私教课").trim();
  const normalizedName = lessonName.toLocaleLowerCase();
  const includesDuration = normalizedName.includes(`${duration} min`)
    || normalizedName.includes(`${duration}分钟`)
    || normalizedName.includes(`${duration} 分钟`);
  return includesDuration ? lessonName : `${lessonName} · ${duration} 分钟`;
}
function getBookingChangeRequestLabel(slot, request) {
  const proposal = request?.proposal || {};
  if (proposal.date !== slot.date || proposal.start !== slot.start || proposal.end !== slot.end) return "改期商议中";
  if (proposal.location !== slot.location) return "地点修改商议中";
  if (Number(proposal.price) !== Number(slot.lessonPrice)) return "价格商议中";
  return "修改商议中";
}
function renderCoachBookingCard(slot, model) {
  const text = escapeHtml;
  const student = slot.student || {};
  const duration = Number(slot.lessonDuration) || minutesFromTime(slot.end) - minutesFromTime(slot.start);
  const hasPrice = slot.lessonPrice !== null && slot.lessonPrice !== void 0 && slot.lessonPrice !== "" && Number.isFinite(Number(slot.lessonPrice));
  const price = hasPrice ? `$${Number(slot.lessonPrice).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "价格暂未提供";
  const facts = model.booking(slot);
  const status = facts.status;
  const cancellation = facts.cancellation;
  const lesson = formatCoachBookingLesson(slot, duration);
  const changeRequest = model.activeChange(slot.id);
  const statusTone = facts.cancelled ? "cancelled" : facts.past ? "ended" : "success";
  return `
    <article class="coach-booking-card booking-list-card ${facts.past ? 'is-past' : ''}" data-slot-id="${text(slot.id)}" style="${text(bookingLocationStyle(slot.location))}">
      ${renderBookingListTime(slot, 'coach-booking')}
      <div class="coach-booking-info booking-list-info">
        <div class="coach-booking-student-line booking-list-person">
          <h4>${text(student.name || "学生（未填写姓名）")}</h4>
          <span class="coach-booking-status coach-booking-status--${statusTone} booking-list-status" data-status-tone="${statusTone}">${text(status)}</span>
          ${changeRequest ? `<span class="coach-booking-request-status">${text(getBookingChangeRequestLabel(slot, changeRequest))}</span>` : ""}
          ${changeRequest?.waitingFor === "coach" ? `<span class="coach-booking-request-action">等你回应</span>` : ""}
        </div>
        <p class="coach-booking-location booking-list-location">${renderBookingListLocation(slot.location, 'coach-booking')}</p>
        <p class="coach-booking-course coach-booking-meta booking-list-course"><span>课程</span>${text(lesson)}</p>
        ${student.note ? `<p class="coach-booking-note booking-list-note"><span>学生备注：</span>${text(student.note)}</p>` : ""}
      </div>
      <div class="coach-booking-side booking-list-actions">
        <span class="coach-booking-price booking-list-price">${text(price)}</span>
        <button class="coach-booking-text-action coach-booking-details-action" type="button" data-action="coach-booking-details" data-id="${text(slot.id)}">查看详情</button>
        ${cancellation.allowed ? `<button class="coach-booking-text-action coach-booking-cancel-action" type="button" data-action="coach-cancel-booking" data-id="${text(slot.id)}">取消预约</button>` : ""}
        ${cancellation.reason === "inside-policy-window" ? `<span class="coach-cancellation-contact-note">取消请联系对方</span>` : ""}
      </div>
    </article>`;
}
function renderCoachCalendarFilterSummary(model = captureCoachBookingReadModel()) {
  if (!elements.coachCalendarFilterSummary) return;
  const count = model.weekCount;
  const selectedStudents = model.selectedStudents;
  const selectedLabel = selectedStudents.length === 1 ? selectedStudents[0].name : selectedStudents.length > 1 ? `${selectedStudents.length}位学生` : model.hasStudentFilter ? "未选学生" : "全部学生";
  elements.coachCalendarFilterSummary.classList.toggle("is-empty", count === 0);
  elements.coachCalendarFilterSummary.textContent = count
    ? `正在查看${selectedLabel}的预约 · 本周 ${count} 条`
    : `正在查看${selectedLabel}的预约 · 本周暂无预约`;
  renderCoachBookingStudentPicker(model.students);
}
export { renderCoachCalendarFilterSummary, renderCoachSlots };
