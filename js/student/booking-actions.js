import { lessonDisplayLabel, lessonDisplayName } from "../domain/lesson-catalog.mjs";
import { offerSessionsView } from "./offer-sessions.js";
import { isStudentService, studentAvailability, studentCoach, studentProjection } from "./service-data.js";
import { studentCommands } from "./remote-actions.js";
import { productClient } from "../service/runtime.js";
import { openStudentDialog, closeStudentDialog } from "./dialogs.js";
import { bookLesson, cancelBooking, getBookingLessonOptions, updateBookingStudent } from "../core/bookings.js";
import { rinks, studentHasFullAccess } from "../core/config.js";
import { studentAccountIdentity } from "./identity.mjs";
import { studentBookingElements } from "../dom/student-booking-elements.js";
import { openConfirmDialog } from "../ui/confirm-dialog.js";
import { studentElements } from "../dom/student-elements.js";
import { refreshStudentPage } from "./calendar-controller.js";
import { getFittingLessonOptionsForStart, getConcreteLocationsForCoach, getStudentSlotOptions } from "./queries.js";
import { getSelectedStudentLessonDuration } from "./filter-controls.js";
import { readProfileState, readScheduleState } from "../core/state.js";
import {
  canCancelBooking,
  isPastStudentBooking,
} from "../core/scheduling-rules.js";
import { formatLocationLabel } from "../ui/display.js";
import { showFormMessage } from "../ui/form-message.js";
import { closeBookingDetails, getBookingDetailsSlotId } from "../ui/booking-details.js";
import { h, renderInto, unmountFrom } from "../ui/react.js";
import { formatDate, getCoach, minutesFromTime, timeFromMinutes } from "../core/utils-data.js";
const elements = studentElements;
let selectedOffer = null;
// Return path for direct booking guided from a special request: closing the
// confirmation without booking reopens the untouched request form.
let directBookingReturn = null;
// Stable direct-course entry for day/week views. Opens confirmation only; never books.
function openBookingDialog(slotId, lessonId = "") {
  const slot = isStudentService() ? studentAvailability.find(slotId) : readScheduleState().publishedSlots.find((item) => item.id === slotId);
  if (!slot) return;
  const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
  const profile = readProfileState(slot.coachId).saved;
  const lessons = isStudentService() ? getFittingLessonOptionsForStart(slot, getSelectedStudentLessonDuration()) : getBookingLessonOptions(slot.coachId);
  const lesson = lessons.find((option) => option.id === lessonId) || (isStudentService() ? lessons[0] : getFittingLessonOptionsForStart(slot, getSelectedStudentLessonDuration())[0] || lessons[0]);
  if (!lesson) return;
  const defaultConcreteLocation = profile.servedRinks && profile.servedRinks[0] || profile.homeRink || rinks[0];
  showCreateBookingDialog({ slot, coach, lesson, offer: isStudentService() ? lesson.offer : null, locationOptions: bookingLocationOptionsForSlot(slot), location: slot.location === "Any served rink" ? defaultConcreteLocation : slot.location });
}
// Direct-booking guidance from a special request: the confirmed open offer and
// the student's already entered note prefill the same confirmation dialog.
function openDirectBookingDialog(offer, { note = "", onCancel = null } = {}) {
  if (!offer) return;
  const lesson = { id: offer.lessonId, name: offer.lessonName, price: offer.price, offer };
  const slot = { id: offer.sourceSlotId || offer.id, date: offer.date, start: offer.start };
  const locationOptions = h('option', { value: offer.location }, formatLocationLabel(offer.location));
  showCreateBookingDialog({ slot, coach: studentCoach(offer.coachId), lesson, offer, locationOptions, location: offer.location, note });
  directBookingReturn = onCancel;
  studentBookingElements.bookingDialog.addEventListener("close", () => {
    const back = directBookingReturn;
    directBookingReturn = null;
    back?.();
  }, { once: true });
}
function showCreateBookingDialog({ slot, coach, lesson, offer, locationOptions, location, note = "" }) {
  directBookingReturn = null;
  selectedOffer = offer;
  renderBookingSessions(selectedOffer);
  document.getElementById("bookingDialogHeading").textContent = "确认预约";
  studentBookingElements.bookingSlotId.value = slot.id;
  studentBookingElements.bookingLessonId.value = lesson.id;
  studentBookingElements.bookingDialogMode.value = "create";
  studentBookingElements.dialogTitle.textContent = `${coach.name} · ${lessonDisplayName(lesson.name)} · $${lesson.price} · ${formatDate(slot.date)} ${slot.start}`;
  studentBookingElements.bookingSubmitButton.textContent = "确认预约";
  renderInto(studentBookingElements.bookingLocation, locationOptions);
  studentBookingElements.bookingLocationLabel.classList.remove("is-hidden");
  studentBookingElements.bookingLocation.disabled = false;
  studentBookingElements.bookingLocation.value = location;
  studentBookingElements.bookingForSelf.checked = true;
  studentBookingElements.studentName.value = "";
  studentBookingElements.studentEmail.value = bookingAccountIdentity()?.email || "";
  syncBookingForSelf();
  studentBookingElements.studentNote.value = note;
  if (elements.studentSlotOptionsDialog?.open) {
    elements.studentSlotOptionsDialog.close();
  }
  if (isStudentService()) openStudentDialog(studentBookingElements.bookingDialog); else studentBookingElements.bookingDialog.showModal();
}
function openModifyBookingDialog(slotId) {
  const slot = readScheduleState().publishedSlots.find((item) => item.id === slotId);
  if (!slot || !slot.booked || !slot.student || isPastStudentBooking(slot)) return;
  renderBookingSessions(null);
  document.getElementById("bookingDialogHeading").textContent = "修改预约";
  const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
  studentBookingElements.bookingSlotId.value = slot.id;
  studentBookingElements.bookingDialogMode.value = "modify";
  studentBookingElements.dialogTitle.textContent = `修改预约 · ${coach.name} · ${formatDate(slot.date)} ${slot.start}`;
  studentBookingElements.bookingSubmitButton.textContent = "保存修改";
  studentBookingElements.bookingLocationLabel.classList.add("is-hidden");
  studentBookingElements.bookingLocation.disabled = true;
  studentBookingElements.studentEmailLabel.classList.add("is-hidden");
  studentBookingElements.studentEmail.disabled = true;
  studentBookingElements.studentEmail.required = false;
  studentBookingElements.bookingForSelf.checked = !slot.student.name || slot.student.name === "本人" || slot.student.name === bookingSelfName();
  studentBookingElements.studentName.value = studentBookingElements.bookingForSelf.checked ? "" : slot.student.name;
  syncBookingForSelf();
  studentBookingElements.studentEmail.value = slot.student.email || "";
  studentBookingElements.studentNote.value = slot.student.note || "";
  if (isStudentService()) openStudentDialog(studentBookingElements.bookingDialog); else studentBookingElements.bookingDialog.showModal();
}
function bookingLocationOptionsForSlot(slot) {
  return (slot.location === 'Any served rink' ? getConcreteLocationsForCoach(slot.coachId) : [slot.location]).map(location => h('option', { key: location, value: location }, formatLocationLabel(location)));
}
function openStudentSlotOptions(slotIds) {
  if (!elements.studentSlotOptionsDialog || !elements.studentSlotOptionsList) return;
  const selectedDuration = getSelectedStudentLessonDuration();
  const options = getStudentSlotOptions(slotIds, selectedDuration).sort((a, b) => `${getCoach(a.slot.coachId).name}${a.slot.location}${a.slot.lessonPrice}`.localeCompare(`${getCoach(b.slot.coachId).name}${b.slot.location}${b.slot.lessonPrice}`));
  if (!options.length) return;
  const first = options[0].slot;
  elements.studentSlotOptionsTitle.textContent = `${formatDate(first.date)} ${first.start}`;
  renderInto(elements.studentSlotOptionsList, options.map(({ slot, lesson }) => {
    const coach = isStudentService() ? studentCoach(slot.coachId) : getCoach(slot.coachId);
    const endTime = timeFromMinutes(minutesFromTime(slot.start) + Number(lesson.duration));
    return h('button', { key: `${slot.id}|${lesson.id}`, className: 'student-coach-option', type: 'button', 'data-action': 'book', 'data-id': slot.id, 'data-lesson-id': lesson.id },
      h('strong', null, coach.name), h('span', null, coach.subject), h('small', null, `${slot.start}-${endTime} · ${formatLocationLabel(slot.location)} · ${lessonDisplayLabel(lesson.name, lesson.duration)} · $${lesson.price}`),
      isStudentService() ? offerSessionsView(lesson.offer) : null);
  }));
  if (isStudentService()) openStudentDialog(elements.studentSlotOptionsDialog); else elements.studentSlotOptionsDialog.showModal();
}
async function cancelStudentBooking(slotId, { fromDetails = false } = {}) {
  const findSlot = () => readScheduleState().publishedSlots.find((item) => item.id === slotId);
  const cancellable = (item) => item && (isStudentService() || canCancelBooking(item));
  const shown = findSlot();
  if (!cancellable(shown)) return;
  const confirmed = await openConfirmDialog({
    title: "取消这节预约？",
    message: `确定要取消 ${formatDate(shown.date)} ${shown.start}-${shown.end} 的预约吗？`,
    cancelLabel: "保留预约",
    confirmLabel: "取消预约",
    danger: true,
  });
  // The booking may have changed or been cancelled while the dialog was open.
  const slot = findSlot();
  if (!confirmed || !cancellable(slot)) return;
  if (isStudentService()) return studentCommands.run("cancel-booking", { bookingId: slot.id }, () => { if (fromDetails) closeBookingDetails(); });
  const result = cancelBooking(slot.id, { role: "student", name: slot.student?.name || "学生" });
  if (!result.ok) { showFormMessage(studentBookingElements.formMessage, result.message, true); return; }
  if (fromDetails) closeBookingDetails();
  refreshStudentPage();
}

export function removeStudentBookingFromDetails() {
  return cancelStudentBooking(getBookingDetailsSlotId(), { fromDetails: true });
}

function confirmBooking(event) {
  event.preventDefault();
  // `required` accepts spaces; the server rejects a blank attendee, so stop it here.
  const nameField = studentBookingElements.studentName;
  nameField.setCustomValidity(!studentBookingElements.bookingForSelf.checked && !nameField.value.trim() ? "请填写上课学生姓名。" : "");
  if (!studentBookingElements.bookingForm.reportValidity()) return;
  const slotId = studentBookingElements.bookingSlotId.value;
  const isModify = studentBookingElements.bookingDialogMode.value === "modify";
  const student = {
    name: studentBookingElements.bookingForSelf.checked ? bookingSelfName() : studentBookingElements.studentName.value.trim(),
    email: studentBookingElements.bookingForSelf.checked ? bookingAccountIdentity()?.email || "" : studentBookingElements.studentEmail.value.trim(),
    note: studentBookingElements.studentNote.value.trim(),
  };
  if (isStudentService()) {
    const snapshot = bookingFormSignature();
    const payload = { ...(isModify ? { bookingId: slotId } : selectedOffer ? { slotId: selectedOffer.sourceSlotId || selectedOffer.id, start: selectedOffer.start, location: selectedOffer.location, lessonId: selectedOffer.lessonId } : {}), attendeeName: student.name, note: student.note };
    if (!isModify && !selectedOffer) return;
    return studentCommands.run(isModify ? "modify-booking" : "book", payload, () => { directBookingReturn = null; if (bookingFormSignature() === snapshot) closeStudentDialog(studentBookingElements.bookingDialog); });
  }
  const result = isModify
    ? updateBookingStudent(slotId, student)
    : bookLesson({ slotId, lessonId: studentBookingElements.bookingLessonId.value, student, location: studentBookingElements.bookingLocation.value });
  if (!result.ok) { showFormMessage(studentBookingElements.formMessage, result.message, true); return; }
  studentBookingElements.bookingDialog.close();
  refreshStudentPage();
}

// Shared presentation identity; service booking ownership still belongs to actor.email.
function bookingAccountIdentity() {
  return studentAccountIdentity({ user: productClient.readSession()?.user, service: isStudentService(), fullAccess: studentHasFullAccess });
}
function bookingSelfName() {
  return (isStudentService() ? studentProjection()?.data.studentProfile?.contact?.name : "") || bookingAccountIdentity()?.name || "本人";
}

function syncBookingForSelf(event) {
  const bookingForSelf = studentBookingElements.bookingForSelf.checked;
  studentBookingElements.studentName.setCustomValidity("");
  // Switching to "someone else" must not silently keep the student's own name.
  if (!bookingForSelf && event?.type === "change" && studentBookingElements.studentName.value === bookingSelfName()) studentBookingElements.studentName.value = "";
  studentBookingElements.studentNameLabel.classList.toggle("is-hidden", bookingForSelf);
  studentBookingElements.studentName.disabled = bookingForSelf;
  studentBookingElements.studentName.required = !bookingForSelf;
  if (bookingForSelf) studentBookingElements.studentName.value = bookingSelfName();
  const editableEmail = !bookingForSelf && !isStudentService() && studentBookingElements.bookingDialogMode.value !== "modify";
  studentBookingElements.studentEmailLabel.classList.toggle("is-hidden", !editableEmail);
  studentBookingElements.studentEmail.disabled = !editableEmail;
  studentBookingElements.studentEmail.required = editableEmail;
  studentBookingElements.studentEmail.readOnly = !editableEmail;
}
export {
  cancelStudentBooking,
  confirmBooking,
  openBookingDialog,
  openDirectBookingDialog,
  openModifyBookingDialog,
  openStudentSlotOptions,
  syncBookingForSelf
};

function bookingFormSignature() {
  return JSON.stringify([studentBookingElements.bookingSlotId.value, studentBookingElements.bookingDialogMode.value, studentBookingElements.bookingForSelf.checked, studentBookingElements.studentName.value, studentBookingElements.studentNote.value, studentBookingElements.bookingLessonId.value]);
}

function renderBookingSessions(offer) {
  if (!elements.studentBookingSessions) return;
  const summary = offerSessionsView(offer);
  renderInto(elements.studentBookingSessions, summary);
  elements.studentBookingSessions.hidden = !summary;
}

export function disposeStudentBookingViews() { for (const node of [studentBookingElements.bookingLocation, elements.studentSlotOptionsList, elements.studentBookingSessions]) if (node) unmountFrom(node); }
