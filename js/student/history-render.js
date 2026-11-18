import { isStudentService, studentCoach } from "./service-data.js";
import { studentHasFullAccess } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { canCancelBooking, isPastStudentBooking } from "../core/scheduling-rules.js";
import { isCancelledBooking } from "../domain/scheduling.mjs";
import { formatLocationLabel } from "../ui/display.js";
import { getBookingStatusLabel } from "../ui/booking-status.js";
import { escapeAttribute, escapeHtml } from "../ui/safe-html.mjs";
import { formatDate, getCoach } from "../core/utils-data.js";
import { getStudentBookingHistory } from "./queries.js";

export function renderStudentOwnBookings() {
  if (!elements.studentOwnBookings) return;

  if (!studentHasFullAccess) {
    elements.studentOwnBookings.innerHTML = `
      <p class="empty-state">登录 / 注册后可以查看自己的预约记录。</p>
      <a class="primary-button public-login-link" href="login/index.html">登录 / 注册</a>
    `;
    return;
  }

  const now = new Date();
  const { bookings, upcoming: activeUpcoming, completed } = getStudentBookingHistory(now);

  elements.studentOwnBookings.innerHTML = bookings.length
    ? `
      ${renderStudentBookingSection("还没有进行的课", activeUpcoming, "暂无未进行的预约。", now)}
      ${renderStudentBookingSection("已经上完的课", completed, "暂无已完成课程。", now)}
    `
    : `<p class="empty-state">还没有预约记录。</p>`;
}

function renderStudentBookingSection(title, bookingSlots, emptyText, now) {
  return `
    <section class="student-booking-section">
      <div class="student-booking-section-heading">
        <h4>${title}</h4>
        <span>${bookingSlots.length} 节</span>
      </div>
      <div class="student-mini-list-group">
        ${
          bookingSlots.length
            ? bookingSlots.map(slot => renderStudentMiniBooking(slot, now)).join("")
            : `<p class="empty-state compact-empty">${emptyText}</p>`
        }
      </div>
    </section>
  `;
}

function renderStudentMiniBooking(slot, now) {
  const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
  const past = isPastStudentBooking(slot, now);
  const cancelled = isCancelledBooking(slot);
  const isCompleted = past || cancelled;
  return `
    <article class="student-mini-booking ${isCompleted ? "is-completed" : ""}">
      <div>
        <strong>${escapeHtml(formatDate(slot.date))} · ${escapeHtml(slot.start)}-${escapeHtml(slot.end)}</strong>
        <span>${escapeHtml(slot.student?.name || "本人")} · ${escapeHtml(coach.name)} · ${escapeHtml(formatLocationLabel(slot.location))} · ${escapeHtml(getBookingStatusLabel({ status: slot.status, past, cancelled }))}</span>
      </div>
      <div class="student-mini-booking-actions">
        <small>$${slot.lessonPrice}</small>
        ${
          isCompleted
            ? ""
            : `
              <button class="ghost-button" type="button" data-action="modify-student-booking" data-id="${escapeAttribute(slot.id)}">修改</button>
              ${isStudentService() ? `<button class="ghost-button" type="button" data-action="student-reschedule" data-id="${escapeAttribute(slot.id)}">普通改期</button><button class="ghost-button" type="button" data-action="student-negotiate" data-id="${escapeAttribute(slot.id)}">商议其他安排</button>` : ""}
              ${(isStudentService() || canCancelBooking(slot, now)) ? `<button class="danger-button" type="button" data-action="cancel-student-booking" data-id="${escapeAttribute(slot.id)}">取消</button>` : ""}
            `
        }
      </div>
    </article>
  `;
}
