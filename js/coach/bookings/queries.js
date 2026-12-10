import { addCalendarDays } from "../../domain/calendar-date.mjs";
import { looseMinuteOf } from "../../domain/calendar-primitives.mjs";
import { findSlotAt, isCancelledBooking, isPastBooking, rangesOverlap, slotSort } from "../../domain/scheduling.mjs";
import { getBookingRequestStatus } from "../../domain/booking-requests.mjs";
import { getCancellationEligibility } from "../../domain/booking-policy.mjs";
import { getBookingStatusLabel } from "../../ui/booking-status.js";
import { getCoachBookingStudentKey } from "./student-identity.js";

function matchesCoachBookingStudent(item, studentKeys) {
  return studentKeys === null || studentKeys.includes(getCoachBookingStudentKey(item));
}

function requestActivityTime(request) {
  return (request.events || []).filter(event => event.type === "message" || event.type === "proposal-created").at(-1)?.at || request.createdAt || "";
}

function requestTerminalTime(request) {
  return request.agreedAt || request.expiredAt || request.endedAt || request.events?.at(-1)?.at || request.createdAt || "";
}

function appendByDate(index, record) {
  if (!index.has(record.date)) index.set(record.date, []);
  index.get(record.date).push(record);
}

// Index only the read projection, not feasibility rules. Each search applies the
// existing strict overlap predicate and chooses the first original record.
// Subtree bounds avoid rescanning every published booking for each request.
function indexRequestConflicts(records) {
  const ranges = records.map((record, order) => ({ record, order, start: looseMinuteOf(record.start), end: looseMinuteOf(record.end) }))
    .filter(range => !Number.isNaN(range.start) && !Number.isNaN(range.end))
    .sort((a, b) => a.start - b.start || a.order - b.order);
  function tree(from, to) {
    if (from >= to) return null;
    const middle = (from + to) >>> 1;
    const range = ranges[middle];
    const left = tree(from, middle), right = tree(middle + 1, to);
    return { range, left, right,
      minStart: left?.minStart ?? range.start,
      maxEnd: Math.max(range.end, left?.maxEnd ?? -Infinity, right?.maxEnd ?? -Infinity),
      minOrder: Math.min(range.order, left?.minOrder ?? Infinity, right?.minOrder ?? Infinity),
    };
  }
  const root = tree(0, ranges.length);
  return request => {
    const start = looseMinuteOf(request.proposal.start), end = looseMinuteOf(request.proposal.end);
    let first = null;
    function visit(node) {
      if (!node || node.maxEnd <= start || node.minStart >= end || (first && node.minOrder >= first.order)) return;
      const range = node.range;
      if ((!first || range.order < first.order) && range.record.id !== request.bookingId && rangesOverlap(range.start, range.end, start, end)) first = range;
      if ((node.left?.minOrder ?? Infinity) < (node.right?.minOrder ?? Infinity)) { visit(node.left); visit(node.right); }
      else { visit(node.right); visit(node.left); }
    }
    visit(root);
    return first?.record || null;
  };
}

// Snapshot records remain owned by core. Indices are private to this operation;
// no Map/Set or mutable state is exposed to renderers. All selections and clocks
// are explicit, and no UI selection or request lifecycle is changed here.
export function buildCoachBookingReadModel({
  snapshot, coachId, weekStart = "", studentKeys = null, requestStudentKeys = studentKeys,
  period = "upcoming", requestFilter = "all", clock, cancellationLeadMinutes,
}) {
  const students = new Map();
  const weekCounts = new Map();
  const slotsByDate = new Map();
  const blocksByDate = new Map();
  const publishedByDate = new Map();
  const bookingFacts = new Map();
  const activeChanges = new Map();
  const requestFacts = new Map();
  const visibleBookings = [];
  const weekBookings = [];
  const scopedRequests = [];
  const weekEnd = weekStart ? addCalendarDays(weekStart, 7) : "";
  const weekDates = new Set(weekStart ? Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index)) : []);
  const keys = studentKeys?.slice() ?? null;
  const requestKeys = requestStudentKeys?.slice() ?? null;
  let weekCount = 0;
  let pendingCount = 0;
  let visiblePendingCount = 0;
  let currentRequestCount = 0;
  let studentWaitingCount = 0;
  const isHistory = period === "past";
  const rememberStudent = item => {
    const key = getCoachBookingStudentKey(item);
    students.set(key, { key, id: item.student?.id || key, name: item.student?.name || "学生（未填写姓名）", email: item.student?.email || "" });
    return key;
  };

  for (const slot of snapshot.slots) {
    if (slot.coachId !== coachId) continue;
    appendByDate(slotsByDate, slot);
    if (!slot.booked) continue;
    const key = rememberStudent(slot);
    const cancelled = isCancelledBooking(slot);
    const past = isPastBooking(slot, clock.at, clock.instant);
    const matches = keys === null || keys.includes(key);
    const cancellation = getCancellationEligibility(slot, clock.at, cancellationLeadMinutes, clock.instant);
    bookingFacts.set(slot, Object.freeze({
      past, cancelled,
      status: getBookingStatusLabel({ status: slot.status, past, cancelled }),
      cancellation: Object.freeze({ allowed: cancellation.allowed, reason: cancellation.reason }),
    }));
    if (!cancelled && slot.date >= weekStart && slot.date < weekEnd && weekStart) {
      weekCounts.set(key, (weekCounts.get(key) || 0) + 1);
      if (matches) weekCount++;
    }
    if (!cancelled && weekDates.has(slot.date)) weekBookings.push(slot);
    if (matches && (cancelled || past) === isHistory) visibleBookings.push(slot);
  }
  for (const block of snapshot.blockedExceptions) {
    if (block.coachId === coachId) appendByDate(blocksByDate, block);
  }
  for (const slot of snapshot.publishedSlots) {
    if (slot.coachId === coachId && slot.booked && !isCancelledBooking(slot)) appendByDate(publishedByDate, slot);
  }
  const conflictsByDate = new Map();
  for (const request of snapshot.bookingRequests) {
    const status = getBookingRequestStatus(request, clock.at);
    // Preserve the original association rule (booking ID), including stable
    // first-record tie breaking when createdAt is equal.
    if (request.type === "booking-change" && status === "negotiating") {
      const previous = activeChanges.get(request.bookingId);
      if (!previous || String(request.createdAt || "").localeCompare(String(previous.createdAt || "")) > 0) activeChanges.set(request.bookingId, request);
    }
    if (request.coachId !== coachId) continue;
    if (request.student) rememberStudent(request);
    let conflict = null;
    if (status === "negotiating") {
      const proposal = request.proposal;
      if (!conflictsByDate.has(proposal.date)) {
        const records = publishedByDate.get(proposal.date) || [];
        let findConflict;
        try { findConflict = indexRequestConflicts(records); }
        catch {
          // Preserve the original lazy predicate for malformed legacy time types:
          // an excluded self/irrelevant record must not newly throw on indexing.
          findConflict = candidate => records.find(slot => slot.id !== candidate.bookingId
            && rangesOverlap(looseMinuteOf(slot.start), looseMinuteOf(slot.end), looseMinuteOf(candidate.proposal.start), looseMinuteOf(candidate.proposal.end))) || null;
        }
        conflictsByDate.set(proposal.date, findConflict);
      }
      conflict = conflictsByDate.get(proposal.date)(request);
    }
    requestFacts.set(request, Object.freeze({ status, conflict, activityTime: requestActivityTime(request), terminalTime: requestTerminalTime(request) }));
    const matches = matchesCoachBookingStudent(request, requestKeys);
    if (status === "negotiating" && request.waitingFor === "coach") {
      pendingCount++;
      if (matches) visiblePendingCount++;
    }
    if (!matches) continue;
    scopedRequests.push(request);
    if (status === "negotiating") {
      currentRequestCount++;
      if (request.waitingFor === "student") studentWaitingCount++;
    }
  }
  const studentList = Object.freeze([...students.values()].map(student => Object.freeze({ ...student, weekCount: weekCounts.get(student.key) || 0 }))
    .sort((a, b) => `${a.name}${a.email}`.localeCompare(`${b.name}${b.email}`, "zh-CN")));
  visibleBookings.sort((a, b) => (isHistory ? -1 : 1) * (slotSort(a, b) || String(a.id).localeCompare(String(b.id))));
  const groups = [];
  for (const slot of visibleBookings) {
    if (groups.at(-1)?.date === slot.date) groups.at(-1).slots.push(slot);
    else groups.push({ date: slot.date, slots: [slot] });
  }
  const requests = scopedRequests.filter(request => {
    const current = requestFacts.get(request).status === "negotiating";
    return current === (requestFilter !== "history") && (requestFilter === "all" || requestFilter === "history" || request.waitingFor === requestFilter);
  }).sort((a, b) => {
    const field = requestFilter === "history" ? "terminalTime" : "activityTime";
    return String(requestFacts.get(b)[field]).localeCompare(String(requestFacts.get(a)[field]));
  });
  for (const records of blocksByDate.values()) Object.freeze(records);
  const noBlocks = Object.freeze([]);
  const requestById = new Map();
  for (const request of requests) if (!requestById.has(request.id)) requestById.set(request.id, request);
  return Object.freeze({
    coachId, weekStart, period, requestFilter,
    clock: Object.freeze({ service: clock.service, timeZone: clock.timeZone }),
    students: studentList, hasStudentFilter: keys !== null,
    selectedStudents: Object.freeze(studentList.filter(student => keys?.includes(student.key))),
    bookings: Object.freeze(visibleBookings),
    groups: Object.freeze(groups.map(group => Object.freeze({ ...group, slots: Object.freeze(group.slots) }))),
    weekBookings: Object.freeze(weekBookings), weekCount,
    requests: Object.freeze(requests), pendingCount, visiblePendingCount, currentRequestCount, studentWaitingCount,
    booking: slot => bookingFacts.get(slot),
    activeChange: bookingId => activeChanges.get(bookingId) || null,
    request: request => requestFacts.get(request),
    visibleRequest: id => requestById.get(id) || null,
    matchesStudent: item => matchesCoachBookingStudent(item, keys),
    slotAt: (date, minutes) => findSlotAt(slotsByDate.get(date) || [], coachId, date, minutes),
    blockAt: (date, minutes) => (blocksByDate.get(date) || []).find(block => minutes >= looseMinuteOf(block.start) && minutes < looseMinuteOf(block.end)),
    blocksOn: date => blocksByDate.get(date) || noBlocks,
  });
}
