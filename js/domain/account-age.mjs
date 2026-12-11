// Age is a self-selected preference, separate from legacy guardian/legal status.
export function readAccountAgeCategory(profile = {}) {
  if (Object.hasOwn(profile, 'ageCategory')) {
    return ['', 'kids-teens', 'adults'].includes(profile.ageCategory) ? profile.ageCategory : '';
  }
  return profile.participantKind === 'minor' ? 'kids-teens' : profile.participantKind === 'adult' ? 'adults' : '';
}
