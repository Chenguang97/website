import { selectElements } from "./select-elements.js";

export const studentElements = selectElements({
  studentHeading: "#studentHeading", studentWelcomeMode: "#studentWelcomeMode",
  studentHistoryDetailsDialog: "#studentHistoryDetailsDialog", studentHistoryDetailsBody: "#studentHistoryDetailsBody",
  studentSpecialRequests: "#studentSpecialRequests", studentSpecialMessage: "#studentSpecialMessage",
  studentCalendarToolbar: "#studentCalendarToolbar",
  studentHistoryCalendarNavigation: "#studentHistoryCalendarNavigation", studentHistoryWeekTitle: "#studentHistoryWeekTitle",
  studentHistoryDateTrigger: "#studentHistoryDateTrigger", studentHistoryDatePopover: "#studentHistoryDatePopover",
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
  studentDateTrigger: "#studentDateTrigger", studentDatePopover: "#studentDatePopover",
  studentLessonDurationFilter: "#studentLessonDurationFilter",
  studentViewDateRange: "#studentViewDateRange", studentDayAvailability: "#studentDayAvailability",
  studentSlotOptionsDialog: "#studentSlotOptionsDialog", studentSlotOptionsTitle: "#studentSlotOptionsTitle",
  studentSlotOptionsList: "#studentSlotOptionsList", closeStudentSlotOptions: "#closeStudentSlotOptions",
}, {
  studentFilterToggles: ".student-filter-toggle", studentTabs: ".student-page-tab", studentPanels: "[data-student-content]",
  studentViewModeButtons: ".student-view-mode-button[data-view-mode]",
});
