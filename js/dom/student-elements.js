import { selectElements } from "./select-elements.js";

export const studentElements = selectElements({
  studentHistoryDetailsDialog: "#studentHistoryDetailsDialog", studentHistoryDetailsBody: "#studentHistoryDetailsBody",
  studentSpecialRequests: "#studentSpecialRequests", studentSpecialMessage: "#studentSpecialMessage",
  studentCalendarToolbar: "#studentCalendarToolbar",
  studentHistoryControls: "#studentHistoryControls", studentHistoryStatus: "#studentHistoryStatus", studentHistoryRange: "#studentHistoryRange", studentHistoryDate: "#studentHistoryDate", studentHistorySummary: "#studentHistorySummary",
  studentBookingSessions: "#studentBookingSessions",
  studentQueryMessage: "#studentQueryMessage",
  studentCoachFilterGroup: "#studentCoachFilterGroup", studentRinkFilterGroup: "#studentRinkFilterGroup",
  studentCoachSearch: "#studentCoachSearch", studentRinkSearch: "#studentRinkSearch",
  studentCoachFilterSummary: "#studentCoachFilterSummary", studentRinkFilterSummary: "#studentRinkFilterSummary",
  studentCoachChips: "#studentCoachChips", studentRinkChips: "#studentRinkChips",
  studentCoachFilterPanel: "#studentCoachFilterPanel", studentRinkFilterPanel: "#studentRinkFilterPanel",
  multiCoachRequestTargets: "#multiCoachRequestTargets", studentSlots: "#studentSlots", studentOwnBookings: "#studentOwnBookings",
  studentAccessMessage: "#studentAccessMessage", studentLoginPrompt: "#studentLoginPrompt", studentControls: "#studentControls",
  studentDateFilter: "#studentDateFilter", studentLessonDurationFilter: "#studentLessonDurationFilter",
  studentPendingDateMessage: "#studentPendingDateMessage", studentDateActions: "#studentDateActions",
  studentViewDateRange: "#studentViewDateRange", studentDayAvailability: "#studentDayAvailability",
  studentSlotOptionsDialog: "#studentSlotOptionsDialog", studentSlotOptionsTitle: "#studentSlotOptionsTitle",
  studentSlotOptionsList: "#studentSlotOptionsList", closeStudentSlotOptions: "#closeStudentSlotOptions",
}, {
  studentFilterToggles: ".student-filter-toggle", studentTabs: ".student-page-tab", studentPanels: "[data-student-content]",
  studentViewModeButtons: ".student-view-mode-button[data-view-mode]",
});
