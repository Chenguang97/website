import { refreshLocalScheduleFacts } from "../../core/scheduling-transactions.js";
import { readLocalScheduleSnapshot } from "../../core/data-store.js";
import { readScheduleState, receivePublishedSchedule } from "../../core/state.js";
import { coachUsesService } from "../service-controller.js";
import { synchronizeExpiredBookingRequestsResult, synchronizeBookingRequestConflictsResult } from "../../core/booking-requests.js";

// Called by action/lifecycle controllers, never a rendering dependency.
export function synchronizeCoachBookingRequests() {
  if (coachUsesService()) return { ok: true, service: true };
  refreshLocalScheduleFacts();
  const snapshot = readLocalScheduleSnapshot(), current = readScheduleState();
  if (snapshot?.requests && JSON.stringify(snapshot.requests) !== JSON.stringify(current.bookingRequests)) receivePublishedSchedule({ slots: current.publishedSlots, scheduling: current.publishedScheduling, blockedExceptions: current.publishedBlockedExceptions, requests: snapshot.requests });
  const expiry = synchronizeExpiredBookingRequestsResult();
  const conflicts = synchronizeBookingRequestConflictsResult();
  return { ok: expiry.ok && conflicts.ok, expiry, conflicts };
}
