let state = { view: 'list', status: 'all', range: 'all', date: '', calendarDate: '', page: 0 };
export function readStudentHistoryState() { return { ...state }; }
export function changeStudentHistory(patch) {
  const next = { ...state };
  if ('view' in patch) next.view = patch.view === 'calendar' ? 'calendar' : 'list';
  if ('status' in patch) next.status = ['upcoming', 'completed', 'cancelled'].includes(patch.status) ? patch.status : 'all';
  if ('range' in patch) next.range = patch.range === 'week' ? 'week' : 'all';
  if ('date' in patch && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) next.date = patch.date;
  if ('calendarDate' in patch && /^\d{4}-\d{2}-\d{2}$/.test(patch.calendarDate)) next.calendarDate = patch.calendarDate;
  next.page = 'page' in patch ? Math.max(0, Math.trunc(patch.page) || 0) : ('status' in patch || 'range' in patch || 'date' in patch) ? 0 : state.page;
  state = next;
}
