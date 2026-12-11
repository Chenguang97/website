let viewMode = "week";
let selectedDate = "";
let dateDraft = "";

export function getStudentDateDraft() { return dateDraft; }
export function setStudentDateDraft(value) { dateDraft = value; }
export function cancelStudentDateDraft() { dateDraft = selectedDate; }

export function getStudentViewMode() { return viewMode; }
export function getStudentSelectedDate() { return selectedDate; }

export function setStudentViewMode(value) {
  viewMode = value === "day" ? "day" : "week";
}

export function selectStudentDate(value) {
  selectedDate = value;
  dateDraft = value;
}

let fullDay = false;
export function studentShowsFullDay() { return fullDay; }
export function toggleStudentFullDay() { fullDay = !fullDay; }
