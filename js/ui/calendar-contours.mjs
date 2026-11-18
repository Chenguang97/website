// Visual union only: source rectangles, time ranges and venue data remain untouched.
export function calendarContours(rectangles, cutouts = []) {
  const valid = rectangles.filter(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2].every(Number.isFinite) && x2 > x1 && y2 > y1);
  const excluded = cutouts.filter(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2].every(Number.isFinite) && x2 > x1 && y2 > y1);
  const coordinates = [...valid, ...excluded];
  const xs = [...new Set(coordinates.flatMap(({ x1, x2 }) => [x1, x2]))].sort((a, b) => a - b);
  const ys = [...new Set(coordinates.flatMap(({ y1, y2 }) => [y1, y2]))].sort((a, b) => a - b);
  const occupied = new Set(), key = (x, y) => `${x},${y}`;
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const covers = (rect) => rect.x1 <= xs[x] && rect.x2 >= xs[x + 1] && rect.y1 <= ys[y] && rect.y2 >= ys[y + 1];
    if (valid.some(covers) && !excluded.some(covers)) occupied.add(key(x, y));
  }
  const remaining = new Set(occupied), components = [];
  while (remaining.size) {
    const cells = [remaining.values().next().value]; remaining.delete(cells[0]);
    for (let index = 0; index < cells.length; index++) {
      const [x, y] = cells[index].split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const next = key(x + dx, y + dy);
        if (remaining.delete(next)) cells.push(next);
      }
    }
    const edges = [];
    for (const cell of cells) {
      const [x, y] = cell.split(',').map(Number), left = xs[x], right = xs[x + 1], top = ys[y], bottom = ys[y + 1];
      if (!occupied.has(key(x, y - 1))) edges.push({ from: [left, top], to: [right, top], direction: 0 });
      if (!occupied.has(key(x + 1, y))) edges.push({ from: [right, top], to: [right, bottom], direction: 1 });
      if (!occupied.has(key(x, y + 1))) edges.push({ from: [right, bottom], to: [left, bottom], direction: 2 });
      if (!occupied.has(key(x - 1, y))) edges.push({ from: [left, bottom], to: [left, top], direction: 3 });
    }
    const starts = new Map(), unused = new Set(edges), loops = [];
    for (const edge of edges) { const point = edge.from.join(','); if (!starts.has(point)) starts.set(point, []); starts.get(point).push(edge); }
    while (unused.size) {
      const first = unused.values().next().value, points = []; let edge = first;
      do {
        points.push(edge.from); unused.delete(edge);
        if (edge.to.join(',') === first.from.join(',')) break;
        const direction = edge.direction;
        edge = (starts.get(edge.to.join(',')) || []).filter((next) => unused.has(next)).sort((a, b) => [1, 0, 3, 2].indexOf((a.direction - direction + 4) % 4) - [1, 0, 3, 2].indexOf((b.direction - direction + 4) % 4))[0];
      } while (edge);
      loops.push(points.filter((point, index) => {
        const previous = points[(index + points.length - 1) % points.length], next = points[(index + 1) % points.length];
        return (point[0] - previous[0]) * (next[1] - point[1]) !== (point[1] - previous[1]) * (next[0] - point[0]);
      }));
    }
    components.push(loops);
  }
  return components;
}

// Compare displayed layers, so splitting records does not outline unchanged neighbors.
export function calendarChangedRegions(before, after) {
  const changed = [];
  for (const date of new Set([...before, ...after].map((range) => range.date))) {
    const oldDay = before.filter((range) => range.date === date), newDay = after.filter((range) => range.date === date);
    const points = [...new Set([...oldDay, ...newDay].flatMap((range) => [range.start, range.end]))].sort();
    for (let index = 0; index < points.length - 1; index++) {
      const start = points[index], end = points[index + 1];
      const location = (ranges) => ranges.find((range) => range.start <= start && range.end >= end)?.location;
      if (location(oldDay) === location(newDay)) continue;
      const last = changed.at(-1);
      if (last?.date === date && last.end === start) last.end = end;
      else changed.push({ date, start, end });
    }
  }
  return changed;
}
