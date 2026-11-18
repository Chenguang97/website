// Pure compatibility transforms. No storage access or writes belong here.
import { migrateLegacyProfilePricing } from "../domain/pricing.mjs";
import { normalizeCoachSpecialties, normalizeCoachTeachingDisciplines, normalizeStartYear, normalizeCustomCoachSpecialties } from "../domain/coach-profile.mjs";
function normalizeProfile(profile, defaultProfile, defaults) {
  const shouldInstallDemoPhoto = !profile.demoPhotoVersion && !(typeof profile.photoUrl === "string" && profile.photoUrl.trim());
  const profileWithPricing = Object.prototype.hasOwnProperty.call(profile, "rate")
    ? profile
    : { ...profile, rate: defaultProfile.rate, basePriceUnitMinutes: defaultProfile.basePriceUnitMinutes };
  const migration = migrateLegacyProfilePricing(profileWithPricing);
  const normalized = { ...defaultProfile, ...migration.profile };
  if (shouldInstallDemoPhoto) normalized.photoUrl = defaultProfile.photoUrl;
  normalized.demoPhotoVersion = defaultProfile.demoPhotoVersion;
  normalized.city = typeof normalized.city === "string" ? normalized.city : "";
  normalized.bio = typeof normalized.bio === "string" ? normalized.bio : "";
  normalized.teachingDisciplines = normalizeCoachTeachingDisciplines(normalized.teachingDisciplines);
  normalized.skatingStartYear = normalizeStartYear(normalized.skatingStartYear);
  normalized.coachingStartYear = normalizeStartYear(normalized.coachingStartYear);
  normalized.specialties = normalizeCoachSpecialties(normalized.specialties);
  normalized.customSpecialties = normalizeCustomCoachSpecialties(normalized.customSpecialties);
  const hadSelectedCustomSpecialties = Array.isArray(profile.selectedCustomSpecialties);
  const selectedCustomSpecialties = hadSelectedCustomSpecialties
    ? normalizeCustomCoachSpecialties(profile.selectedCustomSpecialties)
    : normalized.customSpecialties;
  const customSpecialtySet = new Set(normalized.customSpecialties);
  normalized.selectedCustomSpecialties = selectedCustomSpecialties.filter((specialty) => customSpecialtySet.has(specialty));
  const hadTravelConditions = typeof profile.travelConditions === "string";
  normalized.travelConditions = hadTravelConditions ? profile.travelConditions.trim() : "";
  if (!hadTravelConditions && normalized.travelsToOtherRinks && Number(normalized.travelFee) > 0) {
    normalized.travelConditions = `额外出行费 $${Number(normalized.travelFee)}/次，其他安排可协商。`;
  }
  if (!Array.isArray(normalized.servedRinks) || !normalized.servedRinks.length) {
    normalized.servedRinks = [normalized.homeRink || defaults.firstRink];
  }
  if (!Array.isArray(normalized.lessonOptions) || !normalized.lessonOptions.length) {
    normalized.lessonOptions = defaults.createLessonOptions(Number(normalized.rate || 0));
  } else {
    normalized.lessonOptions = normalized.lessonOptions.slice().sort((a, b) => Number(a.duration) - Number(b.duration));
  }
  const migratedProfileFields = !Array.isArray(profile.customSpecialties)
    || !hadSelectedCustomSpecialties
    || !hadTravelConditions
    || !Array.isArray(profile.teachingDisciplines)
    || !Object.prototype.hasOwnProperty.call(profile, "skatingStartYear")
    || !Object.prototype.hasOwnProperty.call(profile, "coachingStartYear");
  return { profile: normalized, migrated: migration.migrated || !profile.demoPhotoVersion || migratedProfileFields };
}
function normalizeSchedulingData(value) {
  const result = { ...value };
  for (const key of ["configs", "generatedConfigFingerprints"]) {
    result[key] = value?.[key] && typeof value[key] === "object" && !Array.isArray(value[key])
      ? value[key] : {};
  }
  for (const key of ["locks", "blocks", "templates", "dateOverrides", "suggestions"]) {
    result[key] = Array.isArray(value?.[key])
      ? value[key].filter((item) => item && typeof item === "object") : [];
  }
  return result;
}

// Defaults are supplied by the application boundary: demo photo URLs depend on its location.
function decodeProfiles(stored, defaults) {
  if (!stored) return { profiles: defaults.createProfiles(), migrated: false };
  try {
    const parsed = { ...defaults.createProfiles(), ...JSON.parse(stored) };
    let migrated = false;
    const profiles = Object.fromEntries(Object.entries(parsed).map(([coachId, profile]) => {
      const normalized = normalizeProfile({ ...profile, coachId }, defaults.createProfile(coachId), defaults);
      migrated ||= normalized.migrated;
      return [coachId, normalized.profile];
    }));
    return { profiles, migrated };
  } catch {
    return { profiles: defaults.createProfiles(), migrated: false };
  }
}
function decodeLegacyArray(stored, fallback) {
  try { const value = JSON.parse(stored); return Array.isArray(value) ? value : fallback; }
  catch { return fallback; }
}
export { normalizeSchedulingData, decodeProfiles, decodeLegacyArray };
