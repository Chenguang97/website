import { bookingDetailsElements as elements } from "../dom/booking-details-elements.js";
import { readScheduleState } from "../core/state.js";
import { formatLocationLabel } from "./display.js";
import { h, renderInto, unmountFrom } from "./react.js";
import { formatDate } from "../core/utils-data.js";
import { getBookingCancellationEligibility, getBookingCancellationLeadMinutes, hasBookingLocationChanged, isPastStudentBooking } from "../core/scheduling-rules.js";
import { formatCancellationLead } from "../domain/booking-policy.mjs";
import { getBookingStatusLabel } from "./booking-status.js";
import { getBookingRequestStatus } from "../domain/booking-requests.mjs";
import { lessonDisplayLabel } from "../domain/lesson-catalog.mjs";
import { coachRequestStateLabel, coachRequestTypeLabel } from "../coach/bookings/request-view.mjs";
import { getAvailabilityLocation, isCancelledBooking } from "../domain/scheduling.mjs";

export function openBookingDetails(slotId) {
  const snapshot = readScheduleState();
  const slot = snapshot.slots.find((item) => item.id === slotId);
  if (!slot || !slot.booked) return;
  const now = new Date();
  const past = isPastStudentBooking(slot, now);
  const cancelled = isCancelledBooking(slot);
  const student = slot.student || {};
  const duration = Number(slot.lessonDuration) || "";
  const hasPrice = slot.lessonPrice !== null && slot.lessonPrice !== undefined && slot.lessonPrice !== "";
  const locationChanged = document.body.dataset.page === "coach" && hasBookingLocationChanged(slot);
  const actualLocation = formatLocationLabel(slot.location);
  const availabilityLocation = formatLocationLabel(getAvailabilityLocation(slot));
  elements.bookingDetailsTitle.textContent = `${formatDate(slot.date)} ${slot.start} - ${slot.end}`;
  elements.removeBookingDetails.dataset.id = slot.id;
  const cancellation = getBookingCancellationEligibility(slot, now);
  elements.removeBookingDetails.hidden = !cancellation.allowed;
  elements.removeBookingDetails.disabled = !cancellation.allowed;
  const row = (label, value, className) => h('div', { key: label }, h('span', null, label), h('strong', { className }, value));
  const demoEvent = [...(slot.notifications || [])].reverse().find(event => event.channel === 'demo-event');
  const requests = document.body.dataset.page === 'coach' ? snapshot.bookingRequests.filter(request => request.bookingId === slot.id) : [];
  const rows = [
    row('状态', getBookingStatusLabel({ status: slot.status, past, cancelled })),
    row('学生', student.name || '学生'), row('Email', student.email || '暂无 email'),
    locationChanged ? row('授课地点', `该时段开放冰场：${availabilityLocation} → 实际授课地点：${actualLocation}`) : row('场馆', actualLocation),
    row('课程', `${lessonDisplayLabel(slot.lessonName, duration)}${hasPrice ? ` · $${slot.lessonPrice}` : ''}`),
    row('学生备注', student.note || '暂无备注'), row('排课备注', slot.note || '暂无排课备注'),
  ];
  if (cancellation.reason === 'inside-policy-window') rows.push(row('取消政策', `距离上课不足 ${formatCancellationLead(getBookingCancellationLeadMinutes(slot))}，不能通过普通入口直接取消，请联系对方。`));
  if (slot.cancellation) rows.push(row('取消记录', `${slot.cancellation.actorName || slot.cancellation.actorRole || '一方'} · ${new Date(slot.cancellation.at).toLocaleString('zh-CN')}`));
  if (demoEvent) rows.push(row('Demo 事件', demoEvent.message || '已记录本地提示，未发送真实通知。'));
  if (requests.length) rows.push(row('修改请求', requests.map(request => h('button', { key: request.id, className: 'coach-booking-related-request', type: 'button', 'data-request-id': request.id },
    h('span', null, coachRequestTypeLabel(request)), h('strong', null, coachRequestStateLabel(request, getBookingRequestStatus(request, now))))), 'coach-booking-related-requests'));
  renderInto(elements.bookingDetailsBody, rows);
  elements.bookingDetailsDialog.showModal();
}

export function closeBookingDetails() {
  elements.bookingDetailsDialog.close();
  unmountFrom(elements.bookingDetailsBody);
}

export function getBookingDetailsSlotId() {
  return elements.removeBookingDetails.dataset.id || "";
}

