// The profile owner remains whole; these are the exact editable publication
// portions of the existing form, not a second draft or a storage schema.
export const profileSectionFields = Object.freeze({
  basic: Object.freeze(['bio', 'photoUrl']),
  skating: Object.freeze(['teachingDisciplines', 'specialties', 'customSpecialties', 'selectedCustomSpecialties', 'rate', 'basePriceUnitMinutes', 'lessonOptions', 'homeRink', 'servedRinks', 'travelsToOtherRinks', 'travelConditions']),
});
export function profileSectionValues(profile, section) {
  // Preserve candidate insertion order: the existing immutable receipt captures
  // this exact payload against the owner. Field names are an allowlist, not a
  // second schema/canonicalization of an otherwise identical profile.
  const fields = new Set(profileSectionFields[section] || []);
  return Object.fromEntries(Object.entries(profile).filter(([key]) => fields.has(key)));
}
