import { createControlScope } from './control-lifecycle.js';

export function formatLocalWelcome(name, hour) {
  const greeting = hour >= 5 && hour < 12 ? 'Good morning'
    : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${greeting}, ${name}!` : `${greeting}!`;
}

const owners = new WeakMap();
// Browser-local time is deliberately independent of the scheduling time zone.
export function mountLocalWelcome(heading, render) {
  const existing = owners.get(heading);
  if (existing) return existing;
  const document = heading.ownerDocument, view = document.defaultView;
  const scope = createControlScope();
  let destroyed = false;
  function refresh() {
    if (!destroyed) render(new view.Date().getHours());
  }
  refresh();
  const interval = view.setInterval(refresh, 60_000);
  scope.add(() => view.clearInterval(interval));
  scope.listen(view, 'focus', refresh);
  scope.listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  const controller = {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scope.destroy();
      if (owners.get(heading) === controller) owners.delete(heading);
    },
  };
  owners.set(heading, controller);
  return controller;
}
