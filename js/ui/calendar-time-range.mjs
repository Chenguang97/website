// Presentation bounds only. Callers supply records already scoped to their view.
const minute = value => typeof value === 'number' ? value : /^(\d{1,2}):(\d{2})$/.test(value || '') ? Number(value.split(':')[0]) * 60 + Number(value.split(':')[1]) : NaN;
export function calendarTimeRange(rows, { fullDay = false, step = 30, defaultStart = 360, defaultEnd = 1080 } = {}) {
  if (fullDay) return { start: 0, end: 1440 };
  let first = Infinity, last = -Infinity;
  for (const row of rows) {
    const start = minute(row.start), end = minute(row.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 1440 || end <= start) continue;
    first = Math.min(first, start); last = Math.max(last, end);
  }
  return first === Infinity ? { start: defaultStart, end: defaultEnd }
    : { start: Math.floor(first / step) * step, end: Math.min(1440, Math.ceil(last / step) * step) };
}

// Rendered geometry metadata, never scheduling/selection/business state.
export function renderedCalendarTimeRange(calendar) {
  return { start: Number(calendar.dataset.rangeStart), end: Number(calendar.dataset.rangeEnd) };
}
