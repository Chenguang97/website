import { h, Fragment, renderInto, unmountFrom } from './react.js';
import { calendarStep, dayLabels } from "../core/config.js";
import { addDaysIso, minutesFromTime, timeFromMinutes, todayIso } from "../core/utils-data.js";
import { formatLocationShortLabel } from "./display.js";

export function renderWeekCalendarGrid(calendar, weekStart, displayStart, displayEnd, cellStep = calendarStep) {
  calendar.dataset.rangeWeek = weekStart;
  calendar.dataset.rangeStart = String(minutesFromTime(displayStart));
  calendar.dataset.rangeEnd = String(minutesFromTime(displayEnd));
  calendar.dataset.rangeStep = String(cellStep);
  const currentDate = todayIso();
  const displayStartMinutes = minutesFromTime(displayStart);
  const header = [h('div', { key: 'corner', className: 'calendar-corner', style: { gridColumn: 1, gridRow: 1 } }),
    ...dayLabels.map((label, index) => {
      const date = addDaysIso(weekStart, index);
      const [, month, day] = date.split('-').map(Number);
      return h('div', { key: date, className: `calendar-day${date === currentDate ? ' is-today' : ''}`, style: { gridColumn: index + 2, gridRow: 1 }, 'data-date': date, 'aria-current': date === currentDate ? 'date' : undefined },
        h('strong', null, `周${'一二三四五六日'[index]}`), h('span', null, `${month}/${day}${date === currentDate ? ' · 今天' : ''}`));
    })];
  const rows = [];
  for (let minutes = minutesFromTime(displayStart); minutes < minutesFromTime(displayEnd); minutes += cellStep) {
    const gridRow = 2 + minutes - displayStartMinutes;
    if ((minutes - displayStartMinutes) % calendarStep === 0) rows.push(h('div', { key: `time-${minutes}`, className: 'calendar-time', style: { gridColumn: 1, gridRow: `${gridRow} / span ${calendarStep}` } }, timeFromMinutes(minutes)));
    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      rows.push(h('button', { key: `${dayIndex}-${minutes}`, className: 'calendar-cell', type: 'button', style: { gridColumn: dayIndex + 2, gridRow: `${gridRow} / span ${cellStep}` }, 'data-day-index': dayIndex, 'data-minutes': minutes, 'data-duration': cellStep, 'aria-label': `${dayLabels[dayIndex]} ${timeFromMinutes(minutes)}` }));
    }
  }
  // The caller owns cell decorations and appended overlays. A new projection
  // deliberately resets those just as the previous complete grid replacement did.
  calendar.querySelectorAll('.calendar-location-watermark').forEach(unmountFrom);
  unmountFrom(calendar);
  calendar.replaceChildren();
  renderInto(calendar, h(Fragment, null, ...header, ...rows));
}

export function setCalendarCellLocation(cell, location) {
  if (location) cell.dataset.calendarLocation = location;
  else delete cell.dataset.calendarLocation;
}

function createLocationWatermark(calendar, dayIndex, cells, location) {
  const firstCell = cells[0];
  const startMinutes = Number(firstCell.dataset.minutes);
  const endMinutes = Number(cells.at(-1).dataset.minutes) + Number(cells.at(-1).dataset.duration || calendarStep);
  const duration = endMinutes - startMinutes;
  const gridRowStart = firstCell.style.gridRowStart || firstCell.style.gridRow.split("/")[0].trim();
  const watermark = document.createElement("div");
  watermark.className = "calendar-location-watermark";
  watermark.dataset.dayIndex = String(dayIndex);
  watermark.dataset.startMinutes = String(startMinutes);
  watermark.dataset.endMinutes = String(endMinutes);
  watermark.dataset.location = location;
  watermark.style.gridColumn = String(dayIndex + 2);
  watermark.style.gridRow = `${gridRowStart} / span ${duration}`;
  watermark.setAttribute("aria-hidden", "true");

  const text = formatLocationShortLabel(location).toLocaleUpperCase("en-US");
  const repeatCount = Math.max(1, Math.ceil(duration / 210));
  renderInto(watermark, Array.from({ length: repeatCount }, (_, index) => {
    const stagger = (dayIndex + Math.floor(startMinutes / calendarStep) + index) % 2 === 0 ? 42 : 62;
    return h('span', { key: index, className: 'calendar-location-watermark-text', style: { '--watermark-top': `${((index + 0.5) / repeatCount) * 100}%`, '--watermark-left': `${stagger}%` } }, text);
  }));
  calendar.append(watermark);
}

export function renderCalendarLocationWatermarks(calendar) {
  calendar.querySelectorAll(".calendar-location-watermark").forEach((watermark) => { unmountFrom(watermark); watermark.remove(); });
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const cells = [...calendar.querySelectorAll(`.calendar-cell[data-day-index="${dayIndex}"]`)]
      .sort((left, right) => Number(left.dataset.minutes) - Number(right.dataset.minutes));
    let segment = [];
    let segmentLocation = "";

    function flushSegment() {
      if (segment.length && segmentLocation) {
        createLocationWatermark(calendar, dayIndex, segment, segmentLocation);
      }
      segment = [];
      segmentLocation = "";
    }

    cells.forEach((cell) => {
      const location = cell.dataset.calendarLocation || "";
      const minutes = Number(cell.dataset.minutes);
      const isFree = Boolean(location)
        && cell.classList.contains("has-slot")
        && !cell.classList.contains("has-booking")
        && !cell.classList.contains("has-blocked");
      const previous = segment.at(-1);
      const isContinuous = previous
        && location === segmentLocation
        && minutes === Number(previous.dataset.minutes) + Number(previous.dataset.duration || calendarStep);
      if (!isFree) {
        flushSegment();
        return;
      }
      if (!isContinuous) flushSegment();
      if (!segment.length) segmentLocation = location;
      segment.push(cell);
    });
    flushSegment();
  }
}

