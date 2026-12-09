// Keep existing absolute-calendar and fixed-time geometries distinct.
export function positionAnchoredLayer({ anchor, panel, strategy = 'fixed', fallbackParent = anchor.parentElement }) {
  const document = panel.ownerDocument, win = document.defaultView;
  const rect = anchor.getBoundingClientRect();
  if (strategy === 'absolute') {
    const parent = panel.offsetParent || fallbackParent;
    const parentRect = parent.getBoundingClientRect(), box = panel.getBoundingClientRect();
    const width = document.documentElement.clientWidth || win.innerWidth;
    const height = document.documentElement.clientHeight || win.innerHeight;
    const maximumLeft = Math.max(0, width - parentRect.left - box.width - 16);
    panel.style.left = `${Math.max(0, Math.min(rect.left - parentRect.left, maximumLeft))}px`;
    const below = rect.bottom - parentRect.top + 8, above = rect.top - parentRect.top - box.height - 8;
    panel.style.top = `${rect.bottom + box.height + 16 <= height || above < 0 ? below : above}px`;
  } else {
    const width = panel.offsetWidth, height = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(rect.left, win.innerWidth - width - 8))}px`;
    panel.style.top = `${Math.max(8, rect.bottom + height + 8 <= win.innerHeight ? rect.bottom + 6 : rect.top - height - 6)}px`;
  }
}

// Opt-in for layers whose anchor may sit near a viewport edge. Rects are in
// viewport pixels; CSS insets and sizes are in the layer's local zoom space.
// Resetting the insets measures the actual containing-block origin, including
// borders/scroll offsets, without assuming it is the viewport or the anchor.
export function positionViewportLayer({ anchor, panel, gap = 8 }) {
  const win = panel.ownerDocument.defaultView;
  panel.style.left = '0px';
  panel.style.top = '0px';
  const initial = panel.getBoundingClientRect();
  const scale = panel.offsetWidth > 0 ? initial.width / panel.offsetWidth : 1;
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  panel.style.boxSizing = 'border-box';
  panel.style.maxWidth = `${Math.max(0, win.innerWidth - gap * 2) / zoom}px`;
  panel.style.maxHeight = `${Math.max(0, win.innerHeight - gap * 2) / zoom}px`;
  panel.style.overflowY = 'auto';
  const origin = panel.getBoundingClientRect();
  const target = anchor.getBoundingClientRect();
  const left = Math.max(gap, Math.min(target.left, win.innerWidth - origin.width - gap));
  const below = target.bottom + gap;
  const above = target.top - origin.height - gap;
  const preferredTop = below + origin.height <= win.innerHeight - gap ? below : above;
  const top = Math.max(gap, Math.min(preferredTop, win.innerHeight - origin.height - gap));
  panel.style.left = `${(left - origin.left) / zoom}px`;
  panel.style.top = `${(top - origin.top) / zoom}px`;
}
