import { coachUsesService } from "../service-controller.js";
import { synchronizeExpiredBookingRequestsResult, synchronizeBookingRequestConflictsResult } from "../../core/booking-requests.js";

// Called by action/lifecycle controllers, never a rendering dependency.
export function synchronizeCoachBookingRequests() {
  if (coachUsesService()) return { ok: true, service: true };
  const expiry = synchronizeExpiredBookingRequestsResult();
  const conflicts = synchronizeBookingRequestConflictsResult();
  return { ok: expiry.ok && conflicts.ok, expiry, conflicts };
}
