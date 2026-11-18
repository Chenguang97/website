// Catalog commands never rewrite bookings: booked names, durations and prices are snapshots.
import { copyProfileData } from "./profile-editing.mjs";

export function defaultLessonPrice(rate, duration, pricing) {
  return pricing.isValidBasePrice(rate) && Number(duration)
    ? String(pricing.calculateLessonPrice(rate, Number(duration))) : "";
}

export function addCatalogLesson(catalog, input, clock, pricing) {
  const duration = Number(input.duration || 0);
  const errors = {};
  // Preserve the existing duration policy; HTML constraints are a separate boundary.
  if (!duration) errors.duration = "请填写课程时长。";
  if (!input.price) errors.price = "请填写课程价格。";
  else if (!pricing.isValidLessonPrice(input.price)) errors.price = "价格最多保留两位小数。";
  if (Object.keys(errors).length) return { ok: false, errors };
  const stem = `lesson-${clock.now()}`;
  let id = stem, suffix = 1;
  while (catalog.some((lesson) => lesson.id === id)) id = `${stem}-${suffix++}`;
  const lesson = { id, name: input.name.trim() || `${duration}-minute private lesson`, duration, price: Number(input.price), custom: true };
  return { ok: true, catalog: [...copyProfileData(catalog), lesson] };
}

export function editCatalogLesson(catalog, id, input, { saving = false } = {}) {
  const existing = catalog.find((lesson) => lesson.id === id);
  if (!existing) return { ok: false, reason: "missing" };
  const duration = Number(input.duration || existing.duration || 0);
  // Historically an inline empty name uses the previous duration; submit uses the new one.
  const nameDuration = saving ? duration : existing.duration;
  return { ok: true, catalog: catalog.map((lesson) => lesson.id !== id ? copyProfileData(lesson) : {
    ...copyProfileData(lesson), name: input.name.trim() || `${nameDuration}-minute private lesson`,
    duration, price: Number(input.price || existing.price || 0), custom: true,
  }) };
}

export function hasFutureLessonBookings(lesson, bookings, coachId, clock) {
  return bookings.some((booking) => booking.coachId === coachId && booking.booked
    && String(booking.status || "").toLocaleLowerCase() !== "cancelled"
    && booking.date >= clock.today && booking.lessonName === lesson.name
    && Number(booking.lessonDuration) === Number(lesson.duration));
}

export function removeCatalogLesson(catalog, id, bookings, coachId, clock) {
  if (catalog.length <= 1) return { ok: false, reason: "last-lesson", message: "至少保留一个课程选项。" };
  const lesson = catalog.find((item) => item.id === id);
  if (!lesson) return { ok: false, reason: "missing" };
  if (hasFutureLessonBookings(lesson, bookings, coachId, clock)) return { ok: false, reason: "future-booking", message: "这个课程已有未来预约，不能直接删除。" };
  return { ok: true, catalog: copyProfileData(catalog.filter((item) => item.id !== id)) };
}
