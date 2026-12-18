import { renderCoachView } from './react-view.js';
import { readProfileState } from "../core/state.js";
import { coaches, currentCoachId } from "../core/config.js";
import { coachElements } from "../dom/coach-elements.js";
import { formatLocalWelcome, mountLocalWelcome } from "../ui/local-welcome.js";

export function formatCoachWelcome(name, hour) {
  return formatLocalWelcome(name, hour);
}

export function initializeCoachWelcome() {
  return mountLocalWelcome(coachElements.coachHeading, hour => {
    const profile = readProfileState(currentCoachId).saved;
    const name = profile.name?.trim() || coaches.find((coach) => coach.id === currentCoachId)?.name || "Coach";
    renderCoachView(coachElements.coachHeading, formatCoachWelcome(name, hour));
  });
}
