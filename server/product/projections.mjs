import { readRememberedWeeklyScope } from "../../js/domain/availability-scope.mjs";
import { userDto } from "./user-identity.mjs";
import { matchingFreestyleSessions } from "../../js/domain/freestyle-sessions.mjs";
import { sessionOfferDetails } from "./session-details.mjs";
import { privateStudentProfile } from "./student-profile.mjs";
import { profileFields, profileIsPublished } from "./profile-values.mjs";
import { queryAvailability } from "./availability-query.mjs";
import { addCalendarDays } from "../../js/domain/calendar-date.mjs";
import { allowedRinkNames } from "./rink-permissions.mjs";
import { createHmac, randomBytes } from "node:crypto";
import { getBookingRequestStatus } from "../../js/domain/booking-requests.mjs";
import { active, copy, workspace } from "./business-values.mjs";
const select = (value, fields) => Object.fromEntries(fields.filter((key) => Object.hasOwn(value, key)).map((key) => [key, copy(value[key])]));
function publicProfile(profile, coachId, data) {
  if (!profileIsPublished(profile)) return null;
  const result = { ...select(profile, profileFields), id: coachId };
  if (data) {
    result.servedRinks = (profile.servedRinks || []).filter((name) => allowedRinkNames(data, coachId).includes(name));
    result.homeRink = result.servedRinks[0] || "";
  }
  result.lessonOptions = (profile.lessonOptions || []).map((lesson) => select(lesson, ["id", "name", "duration", "price", "custom"]));
  return result;
}
const capabilities = (timeZone) => ({ timeZone, durableService: true, notifications: false, emailDelivery: false, passwordRecovery: false, externalMaps: false, payments: false, waitlist: true, legacyImport: "explicit-admin-mapping" });
function createProjections({ time, secret = randomBytes(32) }) {
  const opaque = (id) => `busy-${createHmac("sha256", secret).update(String(id)).digest("hex").slice(0, 32)}`;
  function project(source, user, users = [], now = /* @__PURE__ */ new Date()) {
    const data = workspace(source);
    const approved = new Set(users.filter((u) => u.role === "coach" && u.status === "active").map((u) => u.coachId));
    const profiles = Object.fromEntries(Object.entries(data.coachProfiles).filter(([id, profile]) => approved.has(id) && profileIsPublished(profile)).map(([id, value]) => [id, publicProfile(value, id, data)]));
    const requestDto = (row) => ({ ...select(row, ["id", "coachId", "studentUserId", "student", "type", "bookingId", "proposal", "proposerRole", "acceptedBy", "waitingFor", "createdAt", "expiresAt", "agreedAt", "endedAt", "endedBy"]), proposal: select(row.proposal || {}, ["date", "start", "end", "location", "lessonId", "lessonName", "duration", "price", "version"]), student: select(row.student || {}, ["name", "email", "note"]), status: getBookingRequestStatus(row, now), events: (row.events || []).map((event) => select(event, ["type", "actorRole", "actorName", "at", "message", "proposalVersion"])) });
    const common = { schemaVersion: 1, coachProfiles: profiles, slots: [], scheduling: { configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [] }, blockedExceptions: [], bookingRequests: [], rinks: data.rinks.map((rink) => select(rink, ["id", "name", "address", "active", "closures"])), rinkPermissions: [], freestyleSessions: data.freestyleSessions.map((row) => select(row, ["id", "rinkId", "date", "start", "end", "name", "title", "price", "capacity", "active"])) };
    const today = time.wall(now).date;
    // Coach/admin edit the full canonical facts; student bootstrap is an
    // explicitly bounded offer projection, refreshed through availability API.
    let offers = [];
    if (!user || user.role === "student") {
      const end = user ? addCalendarDays(today, 30) : time.wall(new Date(now.getTime() + 3 * 36e5)).date;
      const queryData = { ...data, slots: data.slots.filter((row) => row.booked || approved.has(row.coachId)), scheduling: { ...data.scheduling, templates: data.scheduling.templates.filter(row => approved.has(row.coachId)) } };
      offers = queryAvailability({ data: queryData, actor: user || { role: "student" }, input: { start: today, end }, now, time });
      common.availabilityWindow = { start: today, end };
    }
    if (!user) {
      const until = now.getTime() + 3 * 36e5, seen = /* @__PURE__ */ new Set();
      common.availability = offers.flatMap((offer) => {
        const start = time.instant(offer.date, offer.start).getTime();
        if (start >= until) return [];
        const end = time.wall(new Date(Math.min(time.instant(offer.date, offer.end).getTime(), until)));
        const value = { date: offer.date, start: offer.start, end: end.date === offer.date ? end.time : "24:00", hasOpenSlot: true };
        const key = JSON.stringify(value);
        if (seen.has(key)) return [];
        seen.add(key);
        return [value];
      });
      common.coachProfiles = {};
      common.rinks = [];
      common.freestyleSessions = [];
      return common;
    }
    if (user.role === "admin") return { ...common, rinkPermissions: copy(data.rinkPermissions), coachProfiles: Object.fromEntries(Object.entries(data.coachProfiles).map(([id, profile]) => [id, { ...select(profile, profileFields), id }])), slots: copy(data.slots), scheduling: copy(data.scheduling), blockedExceptions: copy(data.blockedExceptions), bookingRequests: data.bookingRequests.map((row) => requestDto(row)), users: users.map(userDto), waitlist: data.waitlist.map((row) => select(row, ["id", "coachId", "date", "start", "end", "location", "createdAt", "status"])), unclaimedBookings: data.slots.filter((row) => row.booked && !row.studentUserId).map((row) => select(row, ["id", "coachId", "date", "start", "end", "status"])) };
    if (user.role === "coach") {
      const own = (row) => row.coachId === user.coachId;
      common.coachProfiles = Object.hasOwn(data.coachProfiles, user.coachId) ? { [user.coachId]: {...copy(data.coachProfiles[user.coachId]),id:user.coachId,coachId:user.coachId} } : { [user.coachId]: { id: user.coachId, coachId: user.coachId, name: user.name, subject: "", city: "", bio: "", photoUrl: "", homeRink: "", servedRinks: [], lessonOptions: [], rate: "", basePriceUnitMinutes: 30, specialties: [], customSpecialties: [], selectedCustomSpecialties: [], teachingDisciplines: [], travelConditions: "" } };
      common.rinkPermissions = copy(data.rinkPermissions.filter(own));
      common.slots = copy(data.slots.filter(own));
      common.blockedExceptions = copy(data.blockedExceptions.filter(own));
      for (const key of ["locks", "blocks", "templates", "dateOverrides", "suggestions"]) common.scheduling[key] = copy(data.scheduling[key].filter(own));
      for (const key of ["configs", "generatedConfigFingerprints", "editingScopes"]) if (Object.hasOwn(data.scheduling[key] || {}, user.coachId)) (common.scheduling[key] ||= {})[user.coachId] = copy(data.scheduling[key][user.coachId]);
      const rememberedWeeklyScope = readRememberedWeeklyScope(data.scheduling, user.coachId);
      if (rememberedWeeklyScope) common.scheduling.weeklyEditingScopes = { [user.coachId]: rememberedWeeklyScope };
      common.bookingRequests = data.bookingRequests.filter(own).map((row) => requestDto(row));
      return common;
    }
    common.slots = data.slots.filter((row) => approved.has(row.coachId) && Object.hasOwn(profiles, row.coachId) || row.studentUserId === user.id).flatMap((row) => {
      if (row.studentUserId === user.id && row.booked) return [{ ...select(row, ["id", "coachId", "date", "start", "end", "location", "availabilityLocation", "booked", "status", "lessonId", "lessonName", "lessonDuration", "lessonPrice", "student", "version", "bookedAt", "modifiedAt", "cancelledAt", "cancelledBy", "cancellation", "specialRequestId"]), ...sessionOfferDetails(matchingFreestyleSessions(row, data.freestyleSessions, data.rinks), row.location) }];
      if (!row.booked && row.location !== "Zoom" && (row.location === "Any served rink" ? !profiles[row.coachId]?.servedRinks?.length : !allowedRinkNames(data, row.coachId).includes(row.location))) return [];
      if (!row.booked) return [];
      if (!active(row) || row.date < today || row.date > common.availabilityWindow.end || time.instant(row.date,row.end) <= now) return [];
      return [{ id: opaque(row.id), coachId: row.coachId, date: row.date, start: row.start, end: row.end, booked: true, status: "Busy", location: "Unavailable" }];
    });
    common.studentProfile = privateStudentProfile(data, user);
    common.availability = offers;
    const openOffers = /* @__PURE__ */ new Map();
    for (const offer of offers) {
      const key = `${offer.id}|${offer.start}|${offer.location}`;
      if (!openOffers.has(key)) openOffers.set(key, { id: `offer-${opaque(key)}`, sourceSlotId: offer.id, coachId: offer.coachId, date: offer.date, start: offer.start, end: offer.end, location: offer.location, availabilityLocation: offer.location, booked: false, offeredLessonIds: [] });
      const row = openOffers.get(key);
      row.end = row.end > offer.end ? row.end : offer.end;
      row.offeredLessonIds.push(offer.lessonId);
    }
    common.slots.push(...openOffers.values());
    common.bookingRequests = data.bookingRequests.filter((row) => row.studentUserId === user.id).map((row) => requestDto(row));
    common.waitlist = copy(data.waitlist.filter((row) => row.studentUserId === user.id));
    // Students receive only closure occupancy, never coach private blocks/config.
    common.blockedExceptions = data.blockedExceptions.filter((row) => approved.has(row.coachId) && Object.hasOwn(profiles, row.coachId) && row.date >= today && row.date <= common.availabilityWindow.end).map((row) => ({ ...select(row, ["coachId", "date", "start", "end"]), id: opaque(row.id), location: "Unavailable" }));
    return common;
  }
  return { project, publicProfile };
}
export {
  capabilities,
  createProjections,
  profileIsPublished,
  publicProfile,
  userDto
};
