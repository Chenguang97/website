// One viewed date and status are shared by list and calendar. This is transient
// navigation state only; no booking, draft or persisted resource is rewritten.
let state = { view: 'list', status: 'all', date: '' };
export function readStudentHistoryState() { return { ...state }; }
export function changeStudentHistory(patch) {
  const next = { ...state };
  if ('view' in patch) next.view = patch.view === 'calendar' ? 'calendar' : 'list';
  if ('status' in patch) next.status = ['upcoming', 'completed', 'cancelled'].includes(patch.status) ? patch.status : 'all';
  if ('date' in patch && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) next.date = patch.date;
  state = next;
}
