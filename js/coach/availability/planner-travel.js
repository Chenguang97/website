import { scheduleTravelLocations, travelDirectionRows } from "../../domain/travel-settings.mjs";
import { datesInRange } from "../../domain/calendar-primitives.mjs";
import { currentCoachId } from "../../core/config.js";
import { getCoachOptimizationInputs } from "../../core/scheduling-rules.js";
import { readScheduleState, readProfileState, getSchedulingConfig } from "../../core/state.js";
import { withTravelPresets } from "../../core/rink-catalog.js";
import { getOptimizationScope } from "./planner-state.js";

export function plannerTravelLocations() {
  const snapshot = readScheduleState();
  const scope = getOptimizationScope();
  const config = getSchedulingConfig();
  const ranges = getCoachOptimizationInputs(currentCoachId, datesInRange(scope.start, scope.end), config).flatMap(input => input.supply);
  const bookings = snapshot.slots.filter((slot) => slot.coachId === currentCoachId && slot.booked && String(slot.status).toLowerCase() !== "cancelled" && slot.date >= scope.start && slot.date <= scope.end);
  const locks = snapshot.scheduling.locks.filter((lock) => lock.coachId === currentCoachId && lock.date >= scope.start && lock.date <= scope.end)
    .flatMap((lock) => lock.kind === "open" ? [lock] : lock.kind === "commute" ? [{ location: lock.origin || lock.from }, { location: lock.destination || lock.to }] : []);
  return scheduleTravelLocations([...ranges, ...bookings, ...locks], readProfileState(currentCoachId).saved.servedRinks || []);
}
export function plannerTravelConfig(config) {
  return withTravelPresets(config, plannerTravelLocations());
}
export function plannerTravelRows(config) {
  const locations = plannerTravelLocations();
  return travelDirectionRows(withTravelPresets(config, locations), locations);
}
