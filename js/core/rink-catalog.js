import { readServiceContext } from "./config.js";
import { demoRinkTravelTimes, demoDefaultRinkTravelMinutes } from "./demo-data.js";

// System totals already include all buffers. Each direction remains independent.
export function travelPresetsFor(locations) {
  if (readServiceContext().service) return [];
  const names = [...new Set(locations)].filter((name) => name && name !== "Any served rink" && name !== "Zoom");
  return names.flatMap((from) => names.filter((to) => to !== from).map((to) => {
    const route = demoRinkTravelTimes.find((item) => item.from === from && item.to === to) || demoRinkTravelTimes.find((item) => item.from === to && item.to === from);
    return { id: `preset:${from}:${to}:base`, from, to, days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "24:00", minutes: route?.minutes ?? demoDefaultRinkTravelMinutes, source: "platform-preset" };
  }));
}

// Keep a stable rule order across draft generation, Save, and reload.
export function withTravelPresets(config, locations = []) {
  // Confirmed stored rules (including legacy provenance) remain untouched.
  if (readServiceContext().service) return config;
  const profile = config.locations.map((place) => place.name);
  const additional = [...new Set([...locations, ...config.travelRules.flatMap((rule) => [rule.from, rule.to])])].filter((name) => !profile.includes(name)).sort();
  return { ...config, travelRules: [...config.travelRules.filter((rule) => rule.source !== "platform-preset"), ...travelPresetsFor([...profile, ...additional])] };
}
