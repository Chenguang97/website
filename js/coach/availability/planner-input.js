import { coachElements } from "../../dom/coach-elements.js";
import { getSchedulingConfig } from "../../core/state.js";
import { minuteOf } from "../../domain/calendar-primitives.mjs";
import { setDirectionTravelMinutes } from "../../domain/travel-settings.mjs";
import { plannerTravelConfig, plannerTravelRows } from "./planner-travel.js";

// Parse current controls into a candidate value; only the controller submits it.
export function readSchedulingSettings() {
  // Configs are JSON owner projections. Create the mutable editor candidate here;
  // service travel projection intentionally retains the readonly input identity.
  let config = JSON.parse(JSON.stringify(plannerTravelConfig(getSchedulingConfig())));
  const root = coachElements.coachSchedulerConfig;
  const value = (node2, selector) => node2.querySelector(selector)?.value || "";
  const checkedDays = (node2) => [...node2.querySelectorAll('[data-field="days"]:checked')].map((input) => Number(input.value));
  config.workHoursSource = "availability";
  config.locations = config.locations.map((location) => ({ ...location, included: true, windows: [] }));
  for (const row of plannerTravelRows(config)) {
    const node = [...root.querySelectorAll('[data-travel-direction]')].find((item) => item.dataset.from === row.from && item.dataset.to === row.to);
    if (!node) continue;
    const raw = node.querySelector('[data-travel-minutes]').value;
    if (raw === String(row.minutes ?? '')) continue;
    config = setDirectionTravelMinutes(config, row.from, row.to, Number(raw));
  }
  const prep = root.querySelector('[data-config="onlinePreparationMinutes"]')?.value;
  config.onlinePreparationMinutes = prep === "" ? "" : Number(prep ?? config.onlinePreparationMinutes ?? 0);
  config.sameRinkGap = Number(value(root, '[data-config="sameRinkGap"]'));
  const mode = value(root, '[data-lunch="mode"]:checked');
  const start = root.querySelector('[data-lunch="start"]')?.value ?? config.lunch.start, end = root.querySelector('[data-lunch="end"]')?.value ?? config.lunch.end;
  config.lunch = mode === "none" ? { mode } : { mode, start, end, duration: mode === "fixed" ? minuteOf(end) - minuteOf(start) : Number(root.querySelector('[data-lunch="duration"]')?.value ?? config.lunch.duration) };
  config.rests = [...root.querySelectorAll("[data-rest]")].map((node2) => ({ days: checkedDays(node2), start: value(node2, '[data-field="start"]'), end: value(node2, '[data-field="end"]') }));
  return config;
}
