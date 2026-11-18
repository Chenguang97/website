import { currentCoachId } from "../../core/config.js";
import { readProfileState, replaceCoachProfileDraft, discardCoachProfileDraft } from "../../core/state.js";
import { replaceProfileFields } from "../../domain/profile-editing.mjs";
import { basePriceUnitMinutes } from "../../domain/pricing.mjs";

export function readProfileEdit() { return readProfileState(currentCoachId).effective; }
export function replaceProfileEdit(profile) { return replaceCoachProfileDraft(currentCoachId, profile); }
function editProfileFields(fields) { replaceProfileEdit(replaceProfileFields(readProfileEdit(), fields)); }
export function changeProfileBio(bio) { editProfileFields({ bio }); }
export function changeProfileTeachingDisciplines(teachingDisciplines) { editProfileFields({ teachingDisciplines }); }
export function changeProfileSpecialties(specialties) { editProfileFields({ specialties }); }
export function changeProfileLocations(servedRinks) { editProfileFields({ homeRink: servedRinks[0], servedRinks }); }
export function changeProfileTravelPreference(travelsToOtherRinks) { editProfileFields({ travelsToOtherRinks }); }
export function changeProfileTravelConditions(travelConditions) { editProfileFields({ travelConditions }); }
export function changeProfileBasePrice(rate) { editProfileFields({ rate, basePriceUnitMinutes }); }
export function replaceProfileLessons(catalog) { editProfileFields({ lessonOptions: catalog }); }
export function selectProfilePhoto(photoUrl) { editProfileFields({ photoUrl }); }
export function discardProfileEdit() { return discardCoachProfileDraft(currentCoachId); }

// Native invalid inputs keep their raw form value; owner still records the edit.
export function recordProfileInputEdit() { return replaceProfileEdit(readProfileEdit()); }
