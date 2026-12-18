import { h, renderInto } from '../../ui/react.js';
import { calendarTimeRange, renderedCalendarTimeRange } from '../../ui/calendar-time-range.mjs';
import { syncPlanningScopeFields } from './editing-range.js';
import { coachAuthorizedRinks } from "../profile/rink-directory.js";
import {
  readAvailabilityChanges,
  readProfileState,
  getSchedulingConfig,
  readScheduleState,
} from "../../core/state.js";
import { getCoachUnderlyingAvailability } from "../../core/scheduling-rules.js";
import { renderOpenAvailabilityBlocks } from "./open-block-render.js";
import { availabilityShowsFullDay } from "./view-state.js";
import {
  calendarStep,
  currentCoachId,
  defaultStart,
  fullDayEnd,
  fullDayStart,
  rinks,
} from "../../core/config.js";
import { slotOverlapsBlockedException } from "../../core/scheduling-rules.js";
import {
  addDaysIso,
  cellKey,
  isPastCalendarCell,
  minutesFromTime,
  startOfWeekIso,
  timeFromMinutes,
  todayIso,
} from "../../core/utils-data.js";
import { getAvailabilityLocation, isCancelledBooking, isActiveBooking } from "../../domain/scheduling.mjs";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { renderCalendarLocationWatermarks, renderWeekCalendarGrid, setCalendarCellLocation } from "../../ui/calendar-grid.js";
import { formatLocationLabel } from "../../ui/display.js";
import { renderCoachBookingBlocks } from "../calendar-bookings.js";
import { getBookedRinkColor, getRinkColor } from "../calendar-colors.js";
import { renderWorkTimetable, renderPlanningCalendarBlocks, planningCalendarRangeRows } from "./planner-render.js";

export function renderAvailabilityStats() {
  const snapshot = readScheduleState();
  const weekStart = startOfWeekIso(todayIso());
  const weekEnd = addDaysIso(weekStart, 7);
  const weeklySlots = snapshot.slots.filter((slot) => slot.coachId === currentCoachId && slot.date >= weekStart && slot.date < weekEnd);
  const availableHours = weeklySlots
    .filter((slot) => !slot.booked && !slotOverlapsBlockedException(slot))
    .reduce((total, slot) => total + (minutesFromTime(slot.end) - minutesFromTime(slot.start)) / 60, 0);
  if (elements.availableCount) elements.availableCount.textContent = Number.isInteger(availableHours) ? String(availableHours) : availableHours.toFixed(1);
  if (elements.bookedCount) elements.bookedCount.textContent = weeklySlots.filter(isActiveBooking).length;
}

export function populateTimeSelects() {
  const startMinutes = minutesFromTime(fullDayStart);
  const endMinutes = minutesFromTime(fullDayEnd);
  const startOptions = [];

  for (let minutes = startMinutes; minutes < endMinutes; minutes += calendarStep) {
    startOptions.push(h('option', { key: minutes, value: timeFromMinutes(minutes) }, timeFromMinutes(minutes)));
  }


  renderInto(elements.blockDialogStart, startOptions);
  elements.blockDialogStart.value = defaultStart;
  syncEndTimeOptions(elements.blockDialogStart, elements.blockDialogEnd, "12:00");
}

export function syncEndTimeOptions(startSelect, endSelect, preferredEnd = endSelect.value) {
  const step = calendarStep;
  const minimumEnd = minutesFromTime(startSelect.value) + step;
  const options = [];

  for (let minutes = minimumEnd; minutes <= minutesFromTime(fullDayEnd); minutes += step) {
    options.push(h('option', { key: minutes, value: timeFromMinutes(minutes) }, timeFromMinutes(minutes)));
  }

  renderInto(endSelect, options);
  endSelect.value = minutesFromTime(preferredEnd) >= minimumEnd ? preferredEnd : timeFromMinutes(minimumEnd);
}

export function syncLocationOptions() {
  const calendarLocation = elements.calendarLocationType.value;
  const profile = readProfileState(currentCoachId).effective;
  const places = profile.servedRinks?.length ? profile.servedRinks : [profile.homeRink || rinks[0]];
  renderInto(elements.calendarLocationType, [['', '选择时间范围'], ['Any served rink', formatLocationLabel('Any served rink')], ...places.map(place => [place, formatLocationLabel(place)]), ['Zoom', 'Zoom']].map(([value, label]) => h('option', { key: value, value }, label)));
  elements.calendarLocationType.value = calendarLocation;
  renderCalendarRinkOptions();
  renderScheduleLegend();
}

export function renderCalendarRinkOptions() {
  const profileState = readProfileState(currentCoachId);
  const profile = profileState.draft || profileState.saved;
  const servedRinks = profile.servedRinks && profile.servedRinks.length ? profile.servedRinks : [profile.homeRink || rinks[0]];
  const authorizedRinks = coachAuthorizedRinks(servedRinks);
  const options = [
    ["", "选择"],
    ...(authorizedRinks.length ? [["Any served rink", formatLocationLabel("Any served rink")]] : []),
    ...authorizedRinks.map((rink) => [rink, formatLocationLabel(rink)]),
    ["Zoom", "Zoom"],
  ];

  renderInto(elements.calendarRinkOptions, options.map(([value, label]) => {
    const active = elements.calendarLocationType.value === value;
    return h('button', { key: value, className: `rink-option coach-availability-paint-option ${active ? 'active' : ''}`, type: 'button', 'data-rink': value, 'aria-pressed': active, style: { '--rink-option-color': getRinkColor(value) } },
      value ? h('i', { className: 'legend-dot', 'aria-hidden': true }) : h('span', { 'aria-hidden': true }, '↖'),
      h('span', { className: 'coach-calendar-tool-check', 'aria-hidden': true }, '✓'), h('span', null, label));
  }));
  elements.calendarPaintHint.textContent = '';
  elements.calendarPaintHint.hidden = true;
}

function getScheduleLegendItems() {
  const profileState = readProfileState(currentCoachId);
  const profile = profileState.draft || profileState.saved;
  const servedRinks = profile.servedRinks && profile.servedRinks.length ? profile.servedRinks : [profile.homeRink || rinks[0]];
  return [
    ["Any served rink", formatLocationLabel("Any served rink")],
    ...servedRinks.map((rink) => [rink, formatLocationLabel(rink)]),
    ["Zoom", "Zoom"],
  ];
}

function renderScheduleLegend() {
  renderInto(elements.scheduleLegend, [
    ...getScheduleLegendItems().map(([value, label]) => h('div', { key: value, className: 'schedule-legend-row' }, h('strong', null, label),
      h('div', { className: 'schedule-legend-states' },
        h('span', null, h('i', { className: 'legend-dot', style: { background: getRinkColor(value) } }), '可预约'),
        h('span', null, h('i', { className: 'legend-dot', style: { background: getBookedRinkColor(value) } }), '已预约')))),
    h('div', { key: 'blocked', className: 'schedule-legend-row compact' }, h('strong', null, '不可预约'), h('div', { className: 'schedule-legend-states' }, h('span', null, h('i', { className: 'legend-dot blocked' }), '不可预约'))),
    h('p', { key: 'note', className: 'schedule-request-note' }, '商议中的请求不会占用或锁定日历时段。')]);
}


export function renderDragCalendar() {
  const weekStart = startOfWeekIso(elements.calendarWeekStart.value || todayIso());
  const weekEnd = addDaysIso(weekStart, 6);
  const [year, month, day] = weekStart.split("-").map(Number);
  const [endYear, endMonth, endDay] = weekEnd.split("-").map(Number);
  const rangeLabel = `${year}年${month}月${day}日—${endYear !== year ? `${endYear}年` : ""}${endMonth}月${endDay}日`;
  elements.availabilityWeekRange.textContent = rangeLabel;
  elements.availabilityWeekTrigger.setAttribute("aria-label", `选择开放时间周：${rangeLabel}`);
  renderCalendarAvailability();
}

// Partial cells retain the original calendar appearance, with minute-exact color boundaries.
function paintPreciseAvailabilityCell(cell, start, daySlots, changes) {
  const end = start + Number(cell.dataset.duration || calendarStep);
  const ranges = daySlots.filter((slot) => !isCancelledBooking(slot) && minutesFromTime(slot.start) < end && minutesFromTime(slot.end) > start);
  const points = [...new Set([start, end, ...ranges.flatMap((slot) => [Math.max(start, minutesFromTime(slot.start)), Math.min(end, minutesFromTime(slot.end))])])].sort((a, b) => a - b);
  const stops = points.slice(0, -1).map((point, index) => {
    const slot = ranges.find((range) => minutesFromTime(range.start) <= point && minutesFromTime(range.end) > point);
    const color = slot ? `color-mix(in srgb, ${getRinkColor(getAvailabilityLocation(slot))} ${changes.addedSlotIds.includes(slot.id) ? 62 : 50}%, white)` : '#efede9';
    return `${color} ${(point - start) / (end - start) * 100}% ${(points[index + 1] - start) / (end - start) * 100}%`;
  });
  cell.dataset.preciseAvailability = '';
  cell.style.setProperty('--precise-cell-background', `linear-gradient(to bottom, ${stops.join(', ')})`);
}

export function renderCalendarAvailability() {
  syncPlanningScopeFields();
  const snapshot = readScheduleState();
  const changes = readAvailabilityChanges();
  if (!elements.dragCalendar) return;

  const weekStart = elements.calendarWeekStart.value;
  const selectedCoach = currentCoachId;
  const weekEnd = addDaysIso(weekStart, 6);
  const visible = row => row.coachId === selectedCoach && row.date >= weekStart && row.date <= weekEnd;
  const ranges = getCoachUnderlyingAvailability(selectedCoach, weekStart, weekEnd);
  const range = calendarTimeRange([...ranges, ...snapshot.slots.filter(row => visible(row) && isActiveBooking(row)), ...snapshot.blockedExceptions.filter(visible), ...planningCalendarRangeRows(snapshot).filter(visible)], { fullDay: availabilityShowsFullDay() });
  const current = renderedCalendarTimeRange(elements.dragCalendar);
  const step = getSchedulingConfig().enabled ? 15 : calendarStep;
  if (!elements.dragCalendar.children.length || elements.dragCalendar.dataset.rangeWeek !== weekStart || current.start !== range.start || current.end !== range.end || Number(elements.dragCalendar.dataset.rangeStep) !== step) renderWeekCalendarGrid(elements.dragCalendar, weekStart, timeFromMinutes(range.start), timeFromMinutes(range.end), step);
  const cells = elements.dragCalendar.querySelectorAll(".calendar-cell");
  const byDate = new Map();
  ranges.map((range) => ({ ...range, id: range.slotIds[0] })).forEach((slot) => { if (!byDate.has(slot.date)) byDate.set(slot.date, []); byDate.get(slot.date).push(slot); });
  // Index the visible week's bookings once: scanning every stored slot per
  // cell blocked the main thread for ~100ms on each repaint (mode switches).
  const bookingsByDate = new Map();
  snapshot.slots.forEach((item) => {
    if (!visible(item) || !isActiveBooking(item)) return;
    if (!bookingsByDate.has(item.date)) bookingsByDate.set(item.date, []);
    bookingsByDate.get(item.date).push(item);
  });
  cells.forEach((cell) => {
    const date = addDaysIso(weekStart, Number(cell.dataset.dayIndex));
    const minutes = Number(cell.dataset.minutes);
    const slot = (byDate.get(date) || []).find((range) => minutesFromTime(range.start) <= minutes && minutesFromTime(range.end) > minutes);
    const booking = (bookingsByDate.get(date) || []).find((item) => minutesFromTime(item.start) < minutes + Number(cell.dataset.duration || calendarStep) && minutesFromTime(item.end) > minutes);
    const isUnsavedOpen = Boolean(slot && changes.addedSlotIds.includes(slot.id));
    const isUnsavedBlock = !slot && changes.blockedCellKeys.includes(cellKey(date, minutes));
    const isRecurringEdit = changes.recurringCellKeys.includes(cellKey(date, minutes));
    const isPast = isPastCalendarCell(date, minutes, undefined, Number(cell.dataset.duration || calendarStep));

    cell.style.removeProperty("--rink-color");
    if (slot) {
      cell.style.setProperty("--rink-color", getRinkColor(getAvailabilityLocation(slot)));
    }
    setCalendarCellLocation(cell, slot ? getAvailabilityLocation(slot) : "");
    cell.classList.toggle("has-slot", Boolean(slot));
    cell.classList.toggle("has-booking", Boolean(booking));
    cell.classList.toggle("has-blocked", !slot);
    cell.classList.toggle("is-editing", !slot?.booked && (isUnsavedOpen || isUnsavedBlock || isRecurringEdit));
    cell.classList.toggle("is-past", isPast);
    cell.title = slot
      ? `${slot.start}-${slot.end} ${formatLocationLabel(getAvailabilityLocation(slot))}${slot.booked ? ` · 已预约 · ${formatLocationLabel(slot.location)}` : " · 可预约"}${isPast ? " · 已过去" : ""}`
      : `不可预约${isPast ? " · 已过去" : ""}`;
    cell.setAttribute("aria-label", cell.title);
    paintPreciseAvailabilityCell(cell, minutes, byDate.get(date) || [], changes);
  });
  renderCalendarLocationWatermarks(elements.dragCalendar);
  renderCoachBookingBlocks({
    calendar: elements.dragCalendar,
    weekStart,
  });
  renderPlanningCalendarBlocks();
  renderOpenAvailabilityBlocks();
}

export function renderAvailabilityData() {
  renderWorkTimetable();
  renderAvailabilityStats();
  renderCalendarAvailability();
}


