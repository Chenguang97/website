// Presentation geometry only. Scheduling eligibility and offer payloads stay with queries/actions.
const minute = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
export function studentTimeline(rows, { start = 480, end = 1080, step = 30 } = {}) {
  const from = Math.min(start, ...rows.map(row => Math.floor(minute(row.start) / step) * step));
  const until = Math.max(end, ...rows.map(row => Math.ceil(minute(row.end) / step) * step));
  return { start: from, end: until, ticks: Array.from({ length: (until - from) / step }, (_, i) => from + i * step) };
}
export function layoutStudentEvents(rows, start) {
  const result = [];
  for (const date of new Set(rows.map(row => row.slot.date))) {
    const sorted = rows.filter(row => row.slot.date === date).map(row => ({ row, start: minute(row.slot.start), end: minute(row.slot.end) })).sort((a, b) => a.start - b.start || a.end - b.end);
    let group = [], boundary = -1;
    const flush = () => {
      const lanes = [];
      for (const item of group) {
        let lane = lanes.findIndex(end => end <= item.start);
        if (lane === -1) lane = lanes.length;
        lanes[lane] = item.end; item.lane = lane;
      }
      result.push(...group.map(item => ({ ...item, lanes: lanes.length, offset: item.start - start, duration: item.end - item.start })));
      group = [];
    };
    for (const item of sorted) { if (item.start >= boundary) flush(); group.push(item); boundary = Math.max(group.length === 1 ? -1 : boundary, item.end); }
    flush();
  }
  return result;
}
