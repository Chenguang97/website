import { isValidBasePrice, isValidLessonPrice } from "../../js/domain/pricing.mjs";
const profileFields = ["name", "subject", "city", "bio", "photoUrl", "homeRink", "servedRinks", "rate", "basePriceUnitMinutes", "lessonOptions", "teachingDisciplines", "skatingStartYear", "coachingStartYear", "specialties", "customSpecialties", "selectedCustomSpecialties", "travelConditions", "travelsToOtherRinks", "cancellationLeadMinutes"];
const profileIsPublished = (profile) => Boolean(profile && isValidBasePrice(profile.rate) && Array.isArray(profile.servedRinks) && profile.servedRinks.length && Array.isArray(profile.lessonOptions) && profile.lessonOptions.length && profile.lessonOptions.every((lesson) => typeof lesson.id === "string" && Number.isInteger(Number(lesson.duration)) && Number(lesson.duration) > 0 && Number(lesson.duration) <= 1440 && lesson.price !== null && typeof lesson.price !== "boolean" && isValidLessonPrice(lesson.price)));
export {
  profileFields,
  profileIsPublished
};
