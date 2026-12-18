import { h as element } from './react.js';

// Pure presenter for the server's per-booking change log (who, when, what).
// Shared by roles; it reads no state and never renders raw values as HTML.
const roleLabels = { coach: '教练', student: '学生', admin: '管理员' };
const fieldLabels = { date: '日期', time: '时间', location: '地点', attendeeName: '上课人', note: '备注' };

function shown(value) {
  return value === null || value === undefined || value === '' ? '（空）' : String(value);
}
function formatAt(at, timeZone) {
  const instant = new Date(at);
  if (!Number.isFinite(instant.getTime())) return '';
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant).map(part => [part.type, part.value]));
    return `${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}`;
  } catch { return instant.toISOString().slice(0, 16).replace('T', ' '); }
}
// Start and end move together on a reschedule; show them as one time range.
function changes(entry) {
  const fields = Array.isArray(entry?.fields) ? entry.fields : [];
  const before = entry?.before || {}, after = entry?.after || {};
  const rows = [];
  if (fields.includes('start') || fields.includes('end')) {
    const range = side => `${shown(side.start ?? (side === before ? after.start : before.start))}–${shown(side.end ?? (side === before ? after.end : before.end))}`;
    rows.push({ field: 'time', before: range(before), after: range(after) });
  }
  for (const field of fields) if (!['start', 'end'].includes(field)) rows.push({ field, before: shown(before[field]), after: shown(after[field]) });
  return rows;
}

export function bookingChangeLogView(log, { viewerId = null, timeZone } = {}) {
  // Newest first; entries with the same timestamp keep reverse log order (later write on top).
  return (Array.isArray(log) ? log : []).filter(entry => entry && typeof entry === 'object').map((entry, index) => ({ index,
    who: entry.actorId && entry.actorId === viewerId ? '你' : `${roleLabels[entry.actorRole] || '用户'}${entry.actorName ? ` ${entry.actorName}` : ''}`,
    at: entry.at || '', when: formatAt(entry.at, timeZone),
    changes: changes(entry),
  })).filter(entry => entry.changes.length).sort((x, y) => String(y.at).localeCompare(String(x.at)) || y.index - x.index).map(({ index, ...entry }) => entry);
}

function ChangeFields({ changes: rows }) {
  return rows.map((change, index) => element('div', { key: index },
    element('dt', null, fieldLabels[change.field] || change.field),
    element('dd', null, element('span', { className: 'booking-change-before' }, change.before),
      element('span', { className: 'booking-change-next' },
        element('span', { className: 'booking-change-arrow', 'aria-label': '改为' }, '→'),
        element('span', { className: 'booking-change-after' }, change.after)))));
}
export function BookingChangeLog({ log, ...options }) {
  const entries = bookingChangeLogView(log, options);
  if (!entries.length) return null;
  const items = entries.map((entry, index) => element('li', { key: index, className: 'booking-change-entry' },
    element('p', { className: 'booking-change-meta' }, element('strong', null, entry.who), element('time', { dateTime: entry.at }, entry.when)),
    element('dl', { className: 'booking-change-fields' }, element(ChangeFields, { changes: entry.changes }))));
  return element('details', { className: 'booking-change-log' },
    element('summary', null, '修改记录 ', element('span', { className: 'booking-change-count' }, entries.length)),
    element('ol', { className: 'booking-change-list' }, ...items));
}
