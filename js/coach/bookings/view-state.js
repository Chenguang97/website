let fullDay = false;
let period = "upcoming";
export function scheduleShowsFullDay() { return fullDay; }
export function toggleScheduleFullDay() { fullDay = !fullDay; }
export function getBookingListPeriod() { return period; }
export function setBookingListPeriod(value) { period = value === "past" ? "past" : "upcoming"; }
