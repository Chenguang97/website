import { selectElements } from "./select-elements.js";

export const studentBookingElements = selectElements({
  bookingDialog: "#bookingDialog",
  bookingForm: "#bookingForm",
  bookingSlotId: "#bookingSlotId",
  bookingLessonId: "#bookingLessonId",
  bookingDialogMode: "#bookingDialogMode",
  bookingSubmitButton: "#bookingSubmitButton",
  dialogTitle: "#dialogTitle",
  bookingLocationLabel: "#bookingLocationLabel",
  bookingLocation: "#bookingLocation",
  bookingForSelf: "#bookingForSelf",
  studentNameLabel: "#studentNameLabel",
  studentName: "#studentName",
  studentEmailLabel: "#studentEmailLabel",
  studentEmail: "#studentEmail",
  studentNote: "#studentNote",
  closeDialog: "#closeDialog",
  formMessage: "#formMessage",
});
