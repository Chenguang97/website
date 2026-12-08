import { mountStudentCalendarViewport, rememberStudentCalendarViewport, revealStudentCalendarViewport } from "./calendar-viewport.js";
import { createLiquidSwitchMotion } from "../ui/liquid-switch-motion.js";
import { activeStudentPanelStorageKey } from "../core/config.js";
import { studentElements as elements } from "../dom/student-elements.js";
import { writeStorageItem } from "../core/storage-adapter.js";

export function activateStudentPanel(panelId, shouldPersist = true) {
  const targetPanelId = [...elements.studentTabs].some((button) => button.dataset.studentPanel === panelId) ? panelId : "studentBookPanel";
  rememberStudentCalendarViewport();
  document.documentElement.dataset.activeStudentPanel = targetPanelId;
  elements.studentTabs.forEach((item) => {
    const isActive = item.dataset.studentPanel === targetPanelId;
    item.classList.toggle("active", isActive);
    item.setAttribute("aria-selected", String(isActive));
    item.tabIndex = isActive ? 0 : -1;
  });
  elements.studentPanels.forEach((panel) => { const active = panel.dataset.studentContent === targetPanelId; panel.classList.toggle("active", active); panel.hidden = !active || panel.inert; });
  if (targetPanelId === "studentBookPanel") revealStudentCalendarViewport();
  motion?.animate([...elements.studentTabs].find(button => button.dataset.studentPanel === targetPanelId));
  if (shouldPersist) writeStorageItem(activeStudentPanelStorageKey, targetPanelId);
}

export function switchStudentPanel(event) {
  activateStudentPanel(event.currentTarget.dataset.studentPanel);
}


let motion = null;
export function initializeStudentNavigation(scope) {
  mountStudentCalendarViewport(scope);
  if (typeof window.requestAnimationFrame === "function") motion = createLiquidSwitchMotion(elements.studentTabs, { id: "student-tab-liquid", className: "student-tab-liquid", dynamicLayout: true });
  const owned = motion;
  const tabs = [...elements.studentTabs];
  for (const tab of tabs) scope.listen(tab, "keydown", event => {
    const index = tabs.indexOf(tab);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); tabs[next].focus(); activateStudentPanel(tabs[next].dataset.studentPanel);
  });
  scope.add(() => { owned?.destroy(); if (motion === owned) motion = null; });
  owned?.refresh();
}
