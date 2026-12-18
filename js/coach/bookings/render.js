import { h, renderInto } from "../../ui/react.js";
import { BookingGroups } from "./react-list-view.js";
import { captureCoachBookingReadModel } from "./read-model.js";
import { renderCoachBookingStudentPicker } from "./student-picker.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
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
  renderInto(elements.coachSlots, visible.length ? h(BookingGroups, { model }) : h("div", { className: "empty-state coach-booking-empty" }, h("strong", null, `${model.hasStudentFilter ? "所选学生暂无" : "暂无"}${isHistory ? "课程历史记录" : "即将上课的预约"}`), h("p", null, "列表包含所有周的预约。")));
}
function renderCoachCalendarFilterSummary(model = captureCoachBookingReadModel()) {
  if (!elements.coachCalendarFilterSummary) return;
  const count = model.weekCount;
  elements.coachCalendarFilterSummary.classList.toggle("is-empty", count === 0);
  elements.coachCalendarFilterSummary.textContent = `本周共 ${count} 条预约`;
}
export {
  renderCoachCalendarFilterSummary,
  renderCoachSlots
};
