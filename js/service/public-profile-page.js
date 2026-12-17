import { createControlScope } from "../ui/control-lifecycle.js";
import { lessonDisplayName } from "../domain/lesson-catalog.mjs";
import { coaches, currentCoachId, profileStorageKey, studentHasFullAccess } from "../core/config.js";
import { initializeLocalProfileData } from "../core/application-bootstrap.js";
import { createDefaultProfile } from "../core/demo-data.js";
import { storageGetItem } from "../core/storage-adapter.js";
import {
  getCoachSpecialtyLabels,
  getCoachTeachingDisciplineLabels,
} from "../domain/coach-profile.mjs";
import { productClient, readServiceContext } from "./runtime.js";
const owners = new WeakMap();

// Bootstrap alone owns local migration and source selection. Repainting the
// captured public projection never reads storage or starts another migration.
function capturePublicProfile() {
  const service = readServiceContext().service;
  const coachId = new URLSearchParams(location.search).get("coach") || currentCoachId;
  const profiles = service
    ? { [coachId]: productClient.readPublicCoachProfile(coachId)?.profile }
    : initializeLocalProfileData().coachProfiles;
  const coach = service && profiles[coachId]
    ? { id: coachId, name: profiles[coachId].name || "教练" }
    : coaches.find(item => item.id === coachId);
  const profile = coach ? profiles[coachId] || (service ? null : createDefaultProfile(coachId)) : null;
  let isSaved = false;
  if (coach && !service) {
    const saved = storageGetItem(profileStorageKey);
    try { isSaved = Boolean(saved && JSON.parse(saved)[coach.id]); } catch { /* Unreadable legacy data retains the existing fallback label. */ }
  }
  return { service, coach, profile, isSaved };
}

function mountPublicPhoto(view, scope, isActive) {
  const photo = document.getElementById("coachPhoto");
  const fallback = document.getElementById("portraitFallback");
  photo.hidden = true;
  fallback.hidden = false;
  const source = view.profile?.photoUrl;
  if (typeof source !== "string" || !source.trim()) return;
  try {
    const url = new URL(source, location.href);
    const allowed = ["http:", "https:", "file:"].includes(url.protocol) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(source);
    if (!allowed) return;
    photo.alt = `${view.coach.name}的教练照片`;
    scope.listen(photo, "load", () => {
      if (!isActive()) return;
      photo.hidden = false;
      fallback.hidden = true;
    });
    scope.listen(photo, "error", () => {
      if (!isActive()) return;
      photo.hidden = true;
      fallback.hidden = false;
    });
    photo.src = url.href;
  } catch { /* Invalid photo URLs retain the existing portrait fallback. */ }
}

export function initializePublicProfile() {
  const existing = owners.get(document);
  if (existing) return existing;
  const view = capturePublicProfile();
  const scope = createControlScope();
  let active = true;
  const controller = {
    render() { if (active) renderPublicProfile(view); },
    destroy() {
      if (!active) return;
      active = false;
      scope.destroy();
      if (owners.get(document) === controller) owners.delete(document);
    },
  };
  try {
    controller.render();
    if (view.coach) mountPublicPhoto(view, scope, () => active);
  } catch (error) {
    controller.destroy();
    throw error;
  }
  owners.set(document, controller);
  return controller;
}

function renderPublicProfile({ service, coach, profile, isSaved }) {
  const byId = (id) => document.getElementById(id);
  if (!coach) {
    byId("dataNote").hidden = true;
    byId("profileError").hidden = false;
    byId("profileError").textContent = "未找到这位教练的资料。请返回首页或前往预约页选择其他教练。";
    return;
  }
  const disciplines = getCoachTeachingDisciplineLabels(profile.teachingDisciplines);
  const specialties = getCoachSpecialtyLabels(profile.specialties, profile.selectedCustomSpecialties);
  const bookingUrl = new URL("../student/index.html?view=public", location.href);
  bookingUrl.searchParams.set("coach", coach.id);
  if (studentHasFullAccess && !service) bookingUrl.searchParams.set("access", "full");
  const loginUrl = new URL("../student/login/index.html", location.href);
  loginUrl.searchParams.set("coach", coach.id);
  byId("bookCoach").href = bookingUrl.href;
  byId("navBookCoach").href = bookingUrl.href;
  byId("profileLogin").href = loginUrl.href;
  if (studentHasFullAccess) {
    byId("profileLogin").textContent = "进入预约";
    byId("profileLogin").href = bookingUrl.href;
    byId("bookingHelp").textContent = "进入完整课表，选择上课时间。";
  }
  document.title = `${coach.name} · ${disciplines.length ? disciplines.join("、") : "教练"} · 冰场预约`;
  byId("coachName").textContent = coach.name;
  byId("coachDisciplines").textContent = disciplines.join("、");
  byId("coachDisciplines").hidden = !disciplines.length;
  byId("coachInitials").textContent = coach.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("");
  byId("dataNote").textContent = service ? "公开资料 · 资历待核实" : isSaved ? "当前站点保存资料 · 资历待核实" : "本地示例资料 · 待教练确认";
  const bio = typeof profile.bio === "string" ? profile.bio.trim() : "";
  byId("coachBio").textContent = bio;
  byId("aboutCoach").hidden = !bio;
  byId("aboutCoachNav").hidden = !bio;
  byId("teachingSpecialties").hidden = !specialties.length;
  byId("teachingSpecialtiesNav").hidden = !specialties.length;
  byId("coachSpecialties").replaceChildren();
  for (const specialty of specialties) {
    const chip = document.createElement("span");
    chip.textContent = specialty;
    byId("coachSpecialties").append(chip);
  }
  // Number only the sections that are shown, so an empty bio never leaves "03" first.
  const sectionLabels = { aboutCoach: "ABOUT", teachingSpecialties: "FOCUS", teachingRinks: "LOCATIONS" };
  Object.keys(sectionLabels).filter((id) => !byId(id).hidden).forEach((id, index) => {
    const label = byId(id).querySelector(".section-index");
    if (label) label.textContent = `${String(index + 1).padStart(2, "0")} / ${sectionLabels[id]}`;
  });
  const firstVisibleSection = bio ? "aboutCoach" : specialties.length ? "teachingSpecialties" : "teachingRinks";
  byId("profileDetailsLink").href = `#${firstVisibleSection}`;
  const firstVisibleNav = document.querySelector(".section-nav a:not([hidden])");
  firstVisibleNav?.classList.add("active");
  byId("coachRinks").replaceChildren();
  for (const rink of profile.servedRinks || []) {
    const item = document.createElement("li");
    item.textContent = rink;
    byId("coachRinks").append(item);
  }
  if (!byId("coachRinks").children.length) byId("coachRinks").textContent = "服务冰场暂未提供。";
  const travelConditions = typeof profile.travelConditions === "string" ? profile.travelConditions.trim() : "";
  byId("travelNote").textContent = profile.travelsToOtherRinks
    ? `其他冰场授课：可协商。${travelConditions ? ` ${travelConditions}` : ""}`
    : "其他冰场授课：不接受。";
  const lessons = Array.isArray(profile.lessonOptions) ? profile.lessonOptions : [];
  byId("publicLessons").replaceChildren();
  for (const lesson of lessons) {
    const row = document.createElement("li");
    const detail = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = lessonDisplayName(lesson.name, "私教课程");
    const duration = document.createElement("small");
    duration.textContent = Number(lesson.duration) > 0 ? `${Number(lesson.duration)} 分钟 / 次` : "时长暂未提供";
    detail.append(title, duration);
    const price = document.createElement("span");
    price.className = "lesson-price";
    if (lesson.price !== null && lesson.price !== "" && Number.isFinite(Number(lesson.price)) && Number(lesson.price) >= 0) {
      const currency = document.createElement("small");
      currency.textContent = "$";
      price.append(currency, Number(lesson.price).toLocaleString("en-US", { maximumFractionDigits: 2 }));
    } else {
      price.textContent = "价格待提供";
      price.style.fontSize = "12px";
    }
    row.append(detail, price);
    byId("publicLessons").append(row);
  }
  if (!lessons.length) byId("publicLessons").textContent = "课程时长和价格暂未提供。";
  byId("profileLayout").hidden = false;
}
