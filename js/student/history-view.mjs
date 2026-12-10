// Pure pagination/filter projection. Rows already carry product-clock facts.
import { addCalendarDays, startOfCalendarWeek } from '../domain/calendar-date.mjs';
export function studentHistoryView(rows, selection, today, pageSize = 4) {
  const statusRows = rows.filter(row => selection.status === 'all' || row.category === selection.status);
  if (selection.view === 'calendar') {
    const week = startOfCalendarWeek(selection.calendarDate || selection.date || today), end = addCalendarDays(week, 7);
    return { rows: statusRows.filter(row => row.slot.date >= week && row.slot.date < end), total: statusRows.length, weeks: [week], page: 0, pages: 1, week, date: selection.date || today, view: selection.view, status: selection.status, range: selection.range };
  }
  const week = startOfCalendarWeek(selection.date || today), end = addCalendarDays(week, 7);
  const filtered = statusRows.filter(row => selection.range !== 'week' || row.slot.date >= week && row.slot.date < end);
  const currentWeek = startOfCalendarWeek(today);
  const weeks = selection.range === 'week' ? [week] : [...new Set(filtered.map(row => startOfCalendarWeek(row.slot.date)))].sort((a, b) => {
    const futureA = a >= currentWeek, futureB = b >= currentWeek;
    return futureA !== futureB ? futureA ? -1 : 1 : futureA ? a.localeCompare(b) : b.localeCompare(a);
  });
  const pages = Math.max(1, Math.ceil(weeks.length / pageSize)), page = Math.min(selection.page, pages - 1);
  const visibleWeeks = weeks.slice(page * pageSize, (page + 1) * pageSize);
  const included = new Set(visibleWeeks);
  return { rows: filtered.filter(row => included.has(startOfCalendarWeek(row.slot.date))), total: filtered.length, weeks: visibleWeeks, page, pages, week, date: selection.date || today, view: selection.view, status: selection.status, range: selection.range };
}
