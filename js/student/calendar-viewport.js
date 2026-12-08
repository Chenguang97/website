// Scroll belongs to the view, not the saved calendar or booking state.
const positions = new Map();
let frame = null, generation = 0, active = false;
const scrollers = () => [...document.querySelectorAll('#studentBookPanel .student-calendar-scroll')];

export function mountStudentCalendarViewport(scope) {
  active = true;
  const owned = ++generation;
  scope.add(() => {
    if (generation !== owned) return;
    active = false; generation++;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  });
}

export function rememberStudentCalendarViewport() {
  for (const scroller of scrollers()) {
    if (scroller.dataset.viewportReady !== 'true' || !scroller.clientHeight || !scroller.querySelector('[data-action="choose-time"]')) continue;
    positions.set(scroller.dataset.viewportKey, { top: scroller.scrollTop, left: scroller.scrollLeft });
  }
}

export function restoreStudentCalendarViewport(key, { loaded = true } = {}) {
  for (const scroller of scrollers()) {
    scroller.dataset.viewportKey = key;
    scroller.dataset.viewportLoaded = String(loaded);
  }
  revealStudentCalendarViewport();
}

export function revealStudentCalendarViewport() {
  if (!active || typeof requestAnimationFrame !== 'function') return;
  if (frame !== null) cancelAnimationFrame(frame);
  const owned = generation;
  frame = requestAnimationFrame(() => {
    frame = null;
    if (!active || generation !== owned) return;
    for (const scroller of scrollers()) {
      if (!scroller.clientHeight || scroller.dataset.viewportLoaded !== 'true' || scroller.dataset.viewportReady === 'true') continue;
      const position = positions.get(scroller.dataset.viewportKey);
      const first = scroller.querySelector('[data-action="choose-time"]');
      // Keep a row of context above the first available start, below the sticky header.
      const top = first ? first.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 110 : 0;
      scroller.scrollTop = position?.top ?? Math.max(0, top);
      const left = first ? first.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft - 64 : 0;
      scroller.scrollLeft = position?.left ?? (scroller.scrollWidth > scroller.clientWidth ? Math.max(0, left) : 0);
      scroller.dataset.viewportReady = 'true';
    }
  });
}
