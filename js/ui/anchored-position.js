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
