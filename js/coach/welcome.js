import { readProfileState } from "../core/state.js";
import { coaches, currentCoachId } from "../core/config.js";
import { coachElements } from "../dom/coach-elements.js";
import { createControlScope } from "../ui/control-lifecycle.js";

const owners = new WeakMap();

export function formatCoachWelcome(name, hour) {
  const greeting = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
  return `${greeting}, ${name}!`;
}

export function initializeCoachWelcome() {
  const documentRoot = coachElements.coachHeading.ownerDocument;
  const existing = owners.get(documentRoot);
  if (existing) return existing;
  const view = documentRoot.defaultView;
  const scope = createControlScope();
  let destroyed = false;
  function refresh() {
    if (destroyed) return;
    const profile = readProfileState(currentCoachId).saved;
    const name = profile.name?.trim() || coaches.find((coach) => coach.id === currentCoachId)?.name || "Coach";
    coachElements.coachHeading.textContent = formatCoachWelcome(name, new view.Date().getHours());
  }
  refresh();
  const interval = view.setInterval(refresh, 60_000);
  scope.add(() => view.clearInterval(interval));
  scope.listen(view, "focus", refresh);
  scope.listen(documentRoot, "visibilitychange", () => {
    if (!destroyed && documentRoot.visibilityState === "visible") refresh();
  });
  const controller = {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scope.destroy();
      if (owners.get(documentRoot) === controller) owners.delete(documentRoot);
    },
  };
  owners.set(documentRoot, controller);
  return controller;
}
