export const demoStudentIdentity = Object.freeze({ name: "Demo Student", email: "student@example.com", role: "student" });

import {
  calendarStep,
  coaches,
  currentCoachId,
  dayLabels,
  defaultEnd,
  defaultStart,
  recurringFutureWeeks,
  recurringPastWeeks,
  rinks,
  unavailableSelection
} from "./config.js";
import {
  addDaysIso,
  createSlotsFromRange,
  isWeekday,
  minutesFromTime,
  nextWeekdayIso,
  startOfWeekIso,
  todayIso,
  timeFromMinutes,
  weekdayIndex
} from "./utils-data.js";
import { basePriceUnitMinutes, calculateLessonPrice } from "../domain/pricing.mjs";

// Fictional planning totals, including parking and venue access. Not route data.
export const demoDefaultRinkTravelMinutes = 30;
export const demoRinkTravelTimes = Object.freeze([
  { from: "Polar Ice Rink", to: "Arcadia Ice Arena", minutes: demoDefaultRinkTravelMinutes },
  { from: "Polar Ice Rink", to: "Oceanside Ice Arena", minutes: demoDefaultRinkTravelMinutes },
  { from: "Arcadia Ice Arena", to: "Oceanside Ice Arena", minutes: demoDefaultRinkTravelMinutes },
].map(Object.freeze));

function createDefaultProfile(coachId) {
  const index = Math.max(0, coaches.findIndex((coach) => coach.id === coachId));
  const rate = [60, 47, 55][index];
  const pageUrl = typeof globalThis.location?.href === "string"
    ? globalThis.location.href
    : "https://demo.local/coach/index.html";
  const photoUrl = {
    maya: new URL("../assets/coaches/maya-chen.jpg", pageUrl).href,
    alex: new URL("../assets/coaches/alex-rivera.jpg", pageUrl).href,
    sam: new URL("../assets/coaches/sam-patel.jpg", pageUrl).href,
  }[coachId] || "";
  const lessonDurationsByCoach = {
    maya: [30, 45, 60],
    alex: [30, 60],
    sam: [45, 60]
  };
  return {
    coachId,
    rate,
    basePriceUnitMinutes,
    homeRink: rinks[index % rinks.length],
    servedRinks: [...rinks],
    travelsToOtherRinks: false,
    travelFee: 0,
    travelConditions: "",
    city: "",
    bio: "",
    teachingDisciplines: [],
    skatingStartYear: null,
    coachingStartYear: null,
    specialties: [],
    customSpecialties: [],
    selectedCustomSpecialties: [],
    photoUrl,
    demoPhotoVersion: 1,
    lessonOptions: createDefaultLessonOptions(rate, lessonDurationsByCoach[coachId])
  };
}
function createDefaultLessonOptions(rate, durations = [30, 60]) {
  return durations.map((duration) => ({
    id: `lesson-${duration}`,
    name: `${duration} min private lesson`,
    duration,
    price: calculateLessonPrice(rate, duration),
    custom: false
  }));
}
function createDefaultProfiles() {
  return coaches.reduce((profiles, coach) => {
    profiles[coach.id] = createDefaultProfile(coach.id);
    return profiles;
  }, {});
}
function getDefaultAvailabilityLesson(coachId) {
  const profile = createDefaultProfile(coachId);
  const lesson30 = profile.lessonOptions.find((lesson) => Number(lesson.duration) === calendarStep);
  const baseLesson = lesson30 || profile.lessonOptions[0];
  return { ...baseLesson, duration: calendarStep };
}
// The alternate-venue cases need Monday's concrete rinks (Polar 06–09, Arcadia
// 09–12); on any other weekday those times are "Any served rink" and no label shows.
function nextMondayIso() {
  let date = nextWeekdayIso();
  while (weekdayIndex(date) !== 1) date = addDaysIso(date, 1);
  return date;
}
function createLocationChangeDemoBookings() {
  return [
    { date: nextMondayIso(), start: "08:30", location: "Arcadia Ice Arena", name: "Lena Wu", email: "lena.special@example.com", note: "Demo 验证：该时段开放冰场为 Polar Ice Rink，实际授课地点为 Arcadia Ice Arena，应显示「另约场地」。" },
    { date: nextMondayIso(), start: "10:30", location: "Polar Ice Rink", name: "Alexandria Catherine Montgomery", email: "alexandria.special@example.com", note: "Demo 验证：该时段开放冰场为 Arcadia Ice Arena，实际授课地点为 Polar Ice Rink，应显示「另约场地」；用于检查长姓名截断及标签保留。" },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 2), start: "08:30", location: "Polar Ice Rink", name: "Sofia Martinez", email: "any-rink.special@example.com", note: "Demo 验证对照：原开放地点为不限冰场，实际授课地点为 Polar Ice Rink，不应显示「另约场地」。" },
  ];
}
function applyDemoBooking(slots, booking) {
  const slot = slots.find((item) => item.coachId === currentCoachId && item.date === booking.date && item.start === booking.start && !item.booked);
  if (!slot) return false;
  slot.availabilityLocation = slot.availabilityLocation || slot.location || unavailableSelection;
  slot.location = booking.location;
  slot.booked = true;
  slot.student = { name: booking.name, email: booking.email, note: booking.note };
  return true;
}
function ensureLocationChangeDemoBookings(slots) {
  let changed = false;
  createLocationChangeDemoBookings().forEach((booking) => {
    const existing = slots.find((slot) => slot.student?.email === booking.email);
    if (existing) {
      if (existing.student.name !== booking.name || existing.student.note !== booking.note) {
        existing.student = { ...existing.student, name: booking.name, note: booking.note };
        changed = true;
      }
      return;
    }
    changed = applyDemoBooking(slots, booking) || changed;
  });
  return changed;
}
function createDefaultSlots() {
  const generated = [];
  const recurringTemplate = {
    1: [
      { start: "06:00", end: "09:00", location: "Polar Ice Rink" },
      { start: "09:00", end: "12:00", location: "Arcadia Ice Arena" },
      { start: "12:00", end: "16:00", location: "Oceanside Ice Arena" }
    ],
    2: [{ start: defaultStart, end: defaultEnd, location: "Any served rink" }],
    3: [
      { start: "06:00", end: "10:00", location: "Any served rink" },
      { start: "10:00", end: "14:00", location: "Polar Ice Rink" },
      { start: "14:00", end: "16:00", location: "Zoom" }
    ],
    4: [{ start: defaultStart, end: defaultEnd, location: "Any served rink" }],
    5: [
      { start: "06:00", end: "11:00", location: "Arcadia Ice Arena" },
      { start: "11:00", end: "16:00", location: "Any served rink" }
    ]
  };
  coaches.forEach((coach) => {
    const lesson = getDefaultAvailabilityLesson(coach.id);
    for (let offset = -recurringPastWeeks * 7; offset <= recurringFutureWeeks * 7; offset += 1) {
      const date = todayIso(offset);
      if (!isWeekday(date)) continue;
      const dayTemplate = recurringTemplate[weekdayIndex(date)] || [{ start: defaultStart, end: defaultEnd, location: "Any served rink" }];
      dayTemplate.forEach((range) => {
        generated.push(
          ...createSlotsFromRange(
            coach.id,
            date,
            minutesFromTime(range.start),
            minutesFromTime(range.end),
            lesson,
            range.location,
            `Recurring ${dayLabels[(weekdayIndex(date) || 7) - 1]} availability: ${range.start}-${range.end}.`,
            false
          )
        );
      });
    }
  });
  [
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), -7), start: "07:30", location: "Polar Ice Rink", name: "Emily Zhang", email: "emily@example.com", note: "Past lesson: forward stroking review." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), -5), start: "10:30", location: "Polar Ice Rink", name: "Noah Kim", email: "noah@example.com", note: "Past lesson: test program run-through." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), -3), start: "08:00", location: "Arcadia Ice Arena", name: "Ava Patel", email: "ava@example.com", note: "Past lesson: edge quality check." },
    { date: nextWeekdayIso(), start: "07:00", location: "Polar Ice Rink", name: "Emily Zhang", email: "emily@example.com", note: "Working on beginner edges." },
    { date: nextWeekdayIso(), start: "09:30", location: "Arcadia Ice Arena", name: "Emily Zhang", email: "emily@example.com", note: "Wants to review crossovers." },
    ...createLocationChangeDemoBookings(),
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 2), start: "14:00", location: "Zoom", name: "Emily Zhang", email: "emily@example.com", note: "Off-ice rotation check." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 2), start: "10:30", location: "Polar Ice Rink", name: "Noah Kim", email: "noah@example.com", note: "Preparing for freestyle test." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 7), start: "12:30", location: "Oceanside Ice Arena", name: "Noah Kim", email: "noah@example.com", note: "Run-through on bigger ice." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 11), start: "08:30", location: "Arcadia Ice Arena", name: "Ava Patel", email: "ava@example.com", note: "Private lesson before competition." },
    { date: addDaysIso(startOfWeekIso(nextWeekdayIso()), 9), start: "14:30", location: "Zoom", name: "Mia Johnson", email: "mia@example.com", note: "Off-ice jump review." }
  ].forEach((booking) => {
    applyDemoBooking(generated, booking);
  });
  return generated;
}
function createDefaultBookingRequests(slots) {
  const now = new Date();
  const activityAt = (minutesAgo) => new Date(now.getTime() - minutesAgo * 60 * 1000).toISOString();
  const futureOpenSlots = slots.filter((slot) => slot.coachId === currentCoachId && !slot.booked && new Date(`${slot.date}T${slot.start}`) > now).slice(0, 3);
  const futureBookings = slots.filter((slot) => slot.coachId === currentCoachId && slot.booked && new Date(`${slot.date}T${slot.start}`) > now);
  const futureBooking = futureBookings[0];
  const createProposal = (slot, version = 1) => ({
    version,
    date: slot?.date || todayIso(4),
    start: slot?.start || "10:00",
    end: slot?.end || "10:30",
    location: slot?.location || rinks[0],
    lessonName: slot?.lessonName || "30 min private lesson",
    duration: Number(slot?.lessonDuration) || calendarStep,
    price: Number(slot?.lessonPrice) || 60,
  });
  const makeExpiry = (proposal, offsetHours = 72) => {
    const proposedStart = new Date(`${proposal.date}T${proposal.start}`);
    return new Date(Math.min(now.getTime() + offsetHours * 60 * 60 * 1000, proposedStart.getTime())).toISOString();
  };
  const firstProposal = createProposal(futureOpenSlots[0]);
  const secondProposal = createProposal(futureOpenSlots[1]);
  const changeProposal = createProposal(futureBookings[1] || futureOpenSlots[2] || futureOpenSlots[0]);
  return [
    {
      id: "demo-request-special-time",
      type: "new-booking",
      coachId: currentCoachId,
      student: { name: "Lena Wu", email: "lena@example.com" },
      status: "negotiating",
      proposerRole: "student",
      acceptedBy: ["student"],
      waitingFor: "coach",
      proposal: firstProposal,
      expiresAt: makeExpiry(firstProposal),
      createdAt: activityAt(24),
      note: "希望在测试前增加一节专项训练。",
      events: [
        { type: "message", actorRole: "coach", actorName: "Maya Chen", message: "可以考虑，请先确认冰场是否允许外教授课。", at: activityAt(12), demo: true },
        { type: "message", actorRole: "student", actorName: "Lena Wu", message: "我会向冰场确认，确认后马上回复您。", at: activityAt(5), demo: true },
      ],
    },
    {
      id: "demo-request-location",
      type: "new-booking",
      coachId: currentCoachId,
      student: { name: "Mia Johnson", email: "mia@example.com" },
      status: "negotiating",
      proposerRole: "coach",
      acceptedBy: ["coach"],
      waitingFor: "student",
      proposal: secondProposal,
      expiresAt: makeExpiry(secondProposal),
      createdAt: activityAt(40),
      note: "已提出改为 Zoom 的方案，等待学生回应。",
      events: [
        { type: "message", actorRole: "coach", actorName: "Maya Chen", message: "现场时间已满，可以改为 Zoom 做陆地训练。", at: activityAt(18), demo: true },
      ],
    },
    ...(futureBooking ? [{
      id: "demo-request-change",
      type: "booking-change",
      bookingId: futureBooking.id,
      coachId: currentCoachId,
      student: { ...futureBooking.student },
      status: "negotiating",
      proposerRole: "student",
      acceptedBy: ["student"],
      waitingFor: "coach",
      proposal: changeProposal,
      expiresAt: makeExpiry(changeProposal),
      createdAt: activityAt(32),
      note: "希望调整上课时间，原预约在达成前保持不变。",
      events: [],
    }] : []),
  ];
}
export {
  createDefaultBookingRequests,
  createDefaultLessonOptions,
  createDefaultProfile,
  createDefaultProfiles,
  createDefaultSlots,
  ensureLocationChangeDemoBookings,
};


// Once-installed student-owned local examples, never a service fallback.
export function createStudentDemoRequests(slots, now = new Date()) {
  const future = slots.find(slot => slot.coachId === 'maya' && !slot.booked && new Date(`${slot.date}T${slot.start}`) > now);
  const proposal = { version: 1, date: future?.date || todayIso(4, now), start: future?.start || '10:00', end: future ? timeFromMinutes(minutesFromTime(future.start) + 30) : '10:30', location: future?.location === 'Any served rink' ? rinks[0] : future?.location || 'Zoom', lessonId: 'lesson-30', lessonName: '30 min private lesson', duration: 30, price: 60 };
  const at = offset => new Date(now.getTime() - offset * 60000).toISOString();
  const base = { demoStudentScenario: true, type: 'special-booking', coachId: 'maya', student: { name: demoStudentIdentity.name, email: demoStudentIdentity.email }, proposal, expiresAt: new Date(Math.min(now.getTime() + 72*3600000, new Date(`${proposal.date}T${proposal.start}`).getTime())).toISOString(), createdAt: at(30) };
  const message = (actorRole, text, offset) => ({ type: 'message', actorRole, actorName: actorRole === 'student' ? demoStudentIdentity.name : 'Maya Chen', message: text, at: at(offset), demo: true });
  return [
    { ...base, id: 'demo-student-request-pending-v1', status: 'negotiating', proposerRole: 'student', acceptedBy: ['student'], waitingFor: 'coach', events: [message('student', '想在测试前练习转体，可以安排这节专项课吗？', 25)] },
    { ...base, id: 'demo-student-request-conversation-v1', status: 'negotiating', proposerRole: 'coach', acceptedBy: ['coach'], waitingFor: 'student', events: [message('student', '我想重点练习转体起跳，下午是否方便？', 25), message('coach', '可以。先按这份30分钟方案练习起跳和落冰，你也可以继续留言说明目标。', 15)] },
    { ...base, id: 'demo-student-request-agreed-v1', status: 'agreed', demoHistoryExample: true, proposerRole: 'student', acceptedBy: ['student','coach'], waitingFor: null, agreedAt: at(10), events: [message('student', '希望增加一次基础滑行训练。', 25), {type:'proposal-accepted',actorRole:'coach',at:at(10),proposalVersion:1,demo:true}] },
    { ...base, id: 'demo-student-request-declined-v1', status: 'ended', proposerRole: 'student', acceptedBy: ['student'], waitingFor: null, endedBy:{role:'coach',name:'Maya Chen'}, endedAt:at(10), events:[message('student','这天能否加课？',25), message('coach','这次时间无法安排，请另选日期再商议。',15),{type:'request-ended',actorRole:'coach',at:at(10),demo:true}] },
  ];
}
