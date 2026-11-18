import { isPhysicalLocation } from "./schedule-connections.mjs";
// A compact settings projection; date/time-specific rules remain intact until
// the user explicitly replaces or resets that direction.
export function scheduleTravelLocations(ranges, candidateRinks) {
  return [...new Set(ranges.flatMap((range) => range.location === 'Any served rink' ? candidateRinks : [range.location]).filter(isPhysicalLocation))];
}
export function travelDirectionRows(config, locations = config.locations.map((item) => item.name)) {
  const physical = locations.filter(isPhysicalLocation);
  return physical.flatMap((from) => physical.filter((name) => name !== from).map((to) => {
    const rules = config.travelRules.filter((rule) => rule.from === from && rule.to === to);
    const personal = rules.filter((rule) => rule.source !== 'platform-preset');
    const preset = rules.find((rule) => rule.source === 'platform-preset');
    const allDay = personal.find((rule) => !rule.date && rule.start === '00:00' && rule.end === '24:00' && new Set(rule.days).size === 7);
    const uniform = allDay && personal.every((rule) => Number(rule.minutes) === Number(allDay.minutes));
    return { from, to, minutes: personal.length ? uniform ? Number(allDay.minutes) : null : preset?.minutes ?? null, adjusted: personal.length > 0 };
  }));
}
export function setDirectionTravelMinutes(config, from, to, minutes = null) {
  const travelRules = config.travelRules.filter((rule) => rule.from !== from || rule.to !== to || rule.source === 'platform-preset');
  if (minutes !== null) travelRules.push({ id: `coach:${from}:${to}`, source: 'coach', from, to, minutes, days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00' });
  return { ...config, travelRules };
}
