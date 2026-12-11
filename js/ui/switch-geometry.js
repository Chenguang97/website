// Partition adjacent button tracks at their shared midpoint. Outer capsules use
// the adjacent half-gap too, keeping text and capsule centres aligned for a
// uniform gap. Interior bounds touch exactly, including unequal label widths.
export function measureSwitchLayout(bounds, rectangles) {
  if (!bounds.width || !bounds.height || rectangles.some(rect => !rect.width || !rect.height)) return null;
  // DOMRect exposes prototype getters, so spreading loses its geometry.
  rectangles = rectangles.map(rect => ({ left: rect.left, width: rect.width, height: rect.height, right: rect.left + rect.width }));
  const scale = 88 / bounds.height;
  const gaps = rectangles.slice(1).map((rect, i) => Math.max(0, rect.left - rectangles[i].right));
  const height = Math.min(...rectangles.map(rect => Math.min(rect.height, rect.width))) * scale;
  return rectangles.map((rect, i) => {
    const left = i ? (rectangles[i - 1].right + rect.left) / 2 : rect.left - (gaps[0] || 0) / 2;
    const right = i < rectangles.length - 1 ? (rect.right + rectangles[i + 1].left) / 2 : rect.right + (gaps.at(-1) || 0) / 2;
    return { center: ((left + right) / 2 - bounds.left) * scale, width: (right - left) * scale, height };
  });
}
