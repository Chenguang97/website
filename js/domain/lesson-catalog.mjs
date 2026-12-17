// Catalog commands never rewrite bookings: booked names, durations and prices are snapshots.
import { copyProfileData, lessonDurationError } from "./profile-editing.mjs";

export function defaultLessonPrice(rate, duration, pricing) {
  return pricing.isValidBasePrice(rate) && Number(duration)
    ? String(pricing.calculateLessonPrice(rate, Number(duration))) : "";
}

// Legacy/demo catalogs store English default names; every view shows the Chinese one.
export function lessonDisplayName(name, fallback = "私教课") {
  const text = String(name ?? "").trim();
  if (!text) return fallback;
  return text.replace(/^(\d+)(?:\s*min|-minute) private lesson$/i, "$1 分钟私教");
}

// Display name plus duration, without repeating a duration the name already
// states ("90 分钟私教" stays as is; "Freestyle" becomes "Freestyle · 60 分钟").
export function lessonDisplayLabel(name, duration, fallback = "私教课") {
  const label = lessonDisplayName(name, fallback);
  if (!duration) return label;
  const compact = label.toLocaleLowerCase().replace(/\s+/g, "");
  return compact.includes(`${duration}分钟`) || compact.includes(`${duration}min`) ? label : `${label} · ${duration} 分钟`;
}

export function defaultLessonName(duration) {
  return `${duration} 分钟私教`;
}

export function addCatalogLesson(catalog, input, clock, pricing) {
  const duration = Number(input.duration || 0);
  const errors = {};
  // The form is novalidate, so the shared domain rule is the real boundary.
  const durationError = lessonDurationError(input.duration);
  if (durationError) errors.duration = durationError;
  if (!input.price) errors.price = "请填写课程价格。";
  else if (!pricing.isValidLessonPrice(input.price)) errors.price = "价格最多保留两位小数。";
  if (Object.keys(errors).length) return { ok: false, errors };
  const stem = `lesson-${clock.now()}`;
  let id = stem, suffix = 1;
  while (catalog.some((lesson) => lesson.id === id)) id = `${stem}-${suffix++}`;
  const lesson = { id, name: input.name.trim() || defaultLessonName(duration), duration, price: Number(input.price), custom: true };
  return { ok: true, catalog: [...copyProfileData(catalog), lesson] };
}

export function editCatalogLesson(catalog, id, input, { saving = false } = {}) {
  const existing = catalog.find((lesson) => lesson.id === id);
  if (!existing) return { ok: false, reason: "missing" };
  // Inline edits keep the previous value for a momentarily blank field; the save
  // checkpoint keeps exactly what was typed so validation can reject it.
  const blankPrice = String(input.price ?? "").trim() === "";
  const duration = saving ? (String(input.duration ?? "").trim() === "" ? "" : Number(input.duration))
    : Number(input.duration || existing.duration || 0);
  const price = saving ? (blankPrice ? "" : Number(input.price)) : Number(input.price || existing.price || 0);
  // Historically an inline empty name uses the previous duration; submit uses the new one.
  const nameDuration = saving && duration !== "" ? duration : existing.duration;
  return { ok: true, catalog: catalog.map((lesson) => lesson.id !== id ? copyProfileData(lesson) : {
    ...copyProfileData(lesson), name: input.name.trim() || defaultLessonName(nameDuration),
    duration, price, custom: true,
  }) };
}

export function hasFutureLessonBookings(lesson, bookings, coachId, clock) {
  // A rename (including the display-name translation) must not detach future
  // bookings: match the stable lesson id or the displayed name, plus duration.
  return bookings.some((booking) => booking.coachId === coachId && booking.booked
    && String(booking.status || "").toLocaleLowerCase() !== "cancelled"
    && booking.date >= clock.today
    && (booking.lessonId && booking.lessonId === lesson.id || lessonDisplayName(booking.lessonName) === lessonDisplayName(lesson.name))
    && Number(booking.lessonDuration) === Number(lesson.duration));
}

export function removeCatalogLesson(catalog, id, bookings, coachId, clock) {
  if (catalog.length <= 1) return { ok: false, reason: "last-lesson", message: "至少保留一个课程选项。" };
  const lesson = catalog.find((item) => item.id === id);
  if (!lesson) return { ok: false, reason: "missing" };
  if (hasFutureLessonBookings(lesson, bookings, coachId, clock)) return { ok: false, reason: "future-booking", message: "这个课程已有未来预约，不能直接删除。" };
  return { ok: true, catalog: copyProfileData(catalog.filter((item) => item.id !== id)) };
}
