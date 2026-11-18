import { minuteOf, validRange } from "./calendar-primitives.mjs";
const schedulingDefaults = Object.freeze({ sameRinkGap: 0, travelBuffer: 10, startStep: 15, updateMode: "suggest" });
const clone = (value) => JSON.parse(JSON.stringify(value));
function createSchedulingConfig(locations = []) {
  return {
    enabled: false,
    version: 1,
    workDays: Array.from({ length: 7 }, (_, day) => ({ enabled: day < 5, start: "06:00", end: "17:30" })),
    locations: locations.filter((name) => name && name !== "Any served rink" && name !== "Zoom").map((name) => ({ name, included: true, address: "", windows: [] })),
    travelRules: [],
    travelBuffer: schedulingDefaults.travelBuffer,
    sameRinkGap: schedulingDefaults.sameRinkGap,
    onlinePreparationMinutes: 0,
    lunch: { mode: "none", start: "12:00", end: "14:00", duration: 30 },
    rests: [],
    startStep: schedulingDefaults.startStep,
    updateMode: schedulingDefaults.updateMode
  };
}
function normalizeSchedulingConfig(value, locations = []) {
  const defaults = createSchedulingConfig(locations);
  if (!value || typeof value !== "object") return defaults;
  const result = { ...defaults, ...clone(value), updateMode: "suggest", startStep: 15 };
  delete result.preferenceOrder;
  delete result.mandatoryOrder;
  result.workDays = defaults.workDays.map((day, index) => ({ ...day, ...value.workDays?.[index] }));
  const storedLocations = Array.isArray(value.locations) ? value.locations : [];
  result.locations = defaults.locations.map((location) => {
    const saved = storedLocations.find((item) => item?.name === location.name);
    return { ...location, included: saved ? saved.included !== false : !value.enabled, ...saved, windows: Array.isArray(saved?.windows) ? saved.windows : [], ...(result.workHoursSource === "availability" ? { included: true, windows: [] } : {}) };
  });
  result.lunch = { ...defaults.lunch, ...value.lunch };
  if (result.lunch.mode === "fixed") result.lunch.duration = minuteOf(result.lunch.end) - minuteOf(result.lunch.start);
  result.travelRules = Array.isArray(value.travelRules) ? clone(value.travelRules) : [];
  result.rests = Array.isArray(value.rests) ? clone(value.rests) : [];
  result.sameRinkGap = Math.max(0, Number(result.sameRinkGap) || 0);
  result.travelBuffer = Math.max(0, Number(result.travelBuffer) || 0);
  if (validOnlinePreparation(result.onlinePreparationMinutes)) result.onlinePreparationMinutes = Number(result.onlinePreparationMinutes ?? 0);
  return result;
}
function schedulingConfigFingerprint(config) {
  const { version, preferenceOrder, mandatoryOrder, ...rules } = config;
  // Inactive controls and a derived fixed duration must not invalidate a preview.
  if (rules.lunch?.mode === "none") rules.lunch = { mode: "none" };
  else if (rules.lunch?.mode === "fixed") rules.lunch = { mode: "fixed", start: rules.lunch.start, end: rules.lunch.end };
  if (Number(rules.onlinePreparationMinutes ?? 0) === 0) delete rules.onlinePreparationMinutes;
  return JSON.stringify(rules);
}
export function validOnlinePreparation(value) {
  if (value === undefined) return true;
  return (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isInteger(Number(value)) && Number(value) >= 0;
}
function validateSchedulingConfig(config) {
  const errors = [];
  if (config.workHoursSource !== "availability" && !config.workDays?.some((day) => day.enabled)) errors.push("请至少设置一个工作日。");
  config.workDays?.forEach((day, index) => {
    if (config.workHoursSource !== "availability" && day.enabled && !validRange(day.start, day.end)) errors.push(`周${"一二三四五六日"[index]}的工作时间无效。`);
  });
  const selected = config.locations?.filter((location) => location.included) || [];
  if (!selected.length) errors.push("请至少选择一个参与排程的冰场。");
  for (const location of selected) {
    if (config.workHoursSource !== "availability" && !location.windows?.length) errors.push(`请确认 ${location.name} 的可授课时间，不能按全天推定。`);
    for (const window2 of config.workHoursSource === "availability" ? [] : location.windows || []) {
      if (!window2.days?.length || !validRange(window2.start, window2.end)) errors.push(`${location.name} 的可授课时间无效。`);
    }
  }
  if (!Number.isInteger(Number(config.sameRinkGap)) || Number(config.sameRinkGap) < 0) errors.push("同冰场课间间隔应为不小于 0 的整数分钟。");
  if (!Number.isInteger(Number(config.travelBuffer)) || Number(config.travelBuffer) < 0) errors.push("跨场附加缓冲应为不小于 0 的整数分钟。");
  if (!validOnlinePreparation(config.onlinePreparationMinutes)) errors.push("线上课前准备时间应为不小于 0 的整数分钟。");
  for (const rule of config.travelRules || []) {
    if (rule.from === "Zoom" || rule.to === "Zoom") continue;
    if (!rule.from || !rule.to || rule.from === rule.to || !rule.days?.length || !validRange(rule.start, rule.end) || !Number.isInteger(Number(rule.minutes)) || Number(rule.minutes) <= 0) errors.push("请填写有效的方向、适用时段和正整数总通勤分钟数。");
  }
  const lunch = config.lunch;
  if (!["none", "fixed", "flexible"].includes(lunch?.mode)) errors.push("请选择有效的午餐安排方式。");
  if (lunch?.mode === "fixed" && !validRange(lunch.start, lunch.end)) errors.push("午餐结束时间须晚于开始时间。");
  if (lunch?.mode === "flexible" && (!validRange(lunch.start, lunch.end) || !Number.isInteger(Number(lunch.duration)) || Number(lunch.duration) <= 0 || Number(lunch.duration) > minuteOf(lunch.end) - minuteOf(lunch.start))) errors.push("休息时长须为正整数分钟，且能完整放入可安排范围。");
  for (const rest of config.rests || []) if (!rest.days?.length || !validRange(rest.start, rest.end)) errors.push("必须休息时间无效。");
  return [...new Set(errors)];
}

export { schedulingDefaults, createSchedulingConfig, normalizeSchedulingConfig, schedulingConfigFingerprint, validateSchedulingConfig };
