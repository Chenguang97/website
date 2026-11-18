import { coachSpecialtyOptions, customCoachSpecialtyMaxLength, normalizeCustomCoachSpecialties } from "./coach-profile.mjs";

export function copyProfileData(value) {
  if (Array.isArray(value)) return value.map(copyProfileData);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyProfileData(item)]));
  return value;
}

export function replaceProfileFields(profile, fields) {
  return { ...copyProfileData(profile), ...copyProfileData(fields) };
}

export function addProfileSpecialty(profile, input) {
  const value = input.trim();
  if (!value) return { ok: false, message: "请输入专长名称。" };
  if (value.length > customCoachSpecialtyMaxLength) return { ok: false, message: `专长名称不能超过 ${customCoachSpecialtyMaxLength} 个字符。` };
  const current = normalizeCustomCoachSpecialties(profile.customSpecialties);
  const key = value.toLocaleLowerCase();
  if (coachSpecialtyOptions.some((option) => option.label.toLocaleLowerCase() === key) || current.some((item) => item.toLocaleLowerCase() === key)) return { ok: false, message: "该专长已存在。" };
  return { ok: true, draft: replaceProfileFields(profile, { customSpecialties: [...current, value], selectedCustomSpecialties: [...normalizeCustomCoachSpecialties(profile.selectedCustomSpecialties), value] }) };
}

export function selectProfileSpecialty(profile, value, selected) {
  const values = new Set(normalizeCustomCoachSpecialties(profile.selectedCustomSpecialties));
  if (selected) values.add(value); else values.delete(value);
  return replaceProfileFields(profile, { selectedCustomSpecialties: [...values] });
}

export function removeProfileSpecialty(profile, value) {
  return replaceProfileFields(profile, {
    customSpecialties: normalizeCustomCoachSpecialties(profile.customSpecialties).filter((item) => item !== value),
    selectedCustomSpecialties: normalizeCustomCoachSpecialties(profile.selectedCustomSpecialties).filter((item) => item !== value),
  });
}

export function prepareProfileSave(profile, fields, pricing) {
  if (!pricing.isValidBasePrice(fields.rate)) return { ok: false, message: "基础价格必须是大于 0 的整数。" };
  if (fields.lessonOptions.some((lesson) => !pricing.isValidLessonPrice(lesson.price))) return { ok: false, message: "课程价格最多保留两位小数。" };
  if (!fields.servedRinks.length) return { ok: false, message: "请至少选择一个可授课冰场。" };
  return { ok: true, profile: replaceProfileFields(profile, { ...fields, rate: Number(fields.rate), basePriceUnitMinutes: pricing.basePriceUnitMinutes, homeRink: fields.servedRinks[0], travelConditions: fields.travelConditions.trim() }) };
}
