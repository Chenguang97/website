// Only student-owned controls. Shared coach booking dialogs stay in their
// existing mapping; no cross-role aggregate is introduced.
const ids = [
  'studentServiceToolbar', 'studentServiceMessage', 'studentQueryMessage', 'studentServiceRecords', 'studentRequests', 'studentWaitlists', 'studentBatchResults',
  'studentAccountForm', 'studentAccountMessage', 'studentAccountEmail', 'studentAccountSave', 'studentGuardianName', 'studentGuardianPhone', 'studentDefaultCoach', 'studentDefaultRink', 'studentDefaultDuration',
  'studentPasswordOpen', 'studentPasswordDialog', 'studentPasswordForm', 'studentPasswordMessage', 'studentCurrentPassword', 'studentNewPassword',
  'studentChangeDialog', 'studentChangeForm', 'studentChangeDate', 'studentChangeSearch', 'studentChangeMessage', 'studentChangeOffer',
  'studentRequestDialog', 'studentRequestForm', 'studentRequestTitle', 'studentRequestId', 'studentRequestBookingId', 'studentRequestCoach', 'studentRequestDate', 'studentRequestStart', 'studentRequestEnd', 'studentRequestLocation', 'studentRequestLesson', 'studentRequestPrice', 'studentRequestMessage', 'studentBatchChoices',
  'studentDirectBookingDialog', 'studentDirectBookingSummary', 'studentDirectBookingNote', 'studentDirectBookingContinue', 'studentDirectBookingConfirm',
  'studentWaitlistDialog', 'studentWaitlistForm', 'studentWaitlistCoach', 'studentWaitlistDate', 'studentWaitlistStart', 'studentWaitlistEnd', 'studentWaitlistLocation',
];
export function selectStudentServiceElements(root = document) {
  return Object.fromEntries(ids.map(id => [id, root.querySelector(`#${id}`)]));
}
