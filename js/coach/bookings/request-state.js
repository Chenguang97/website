// Finished requests are always listed in the collapsed history section below
// the open requests, so the filter only narrows open requests.
const validFilters = new Set(["all", "coach", "student"]);

let activeFilter = "all";
let selectedRequestId = "";

export function getCoachRequestFilter() {
  return activeFilter;
}

export function setCoachRequestFilter(filter) {
  activeFilter = validFilters.has(filter) ? filter : "all";
  return activeFilter;
}

export function getSelectedCoachRequestId() {
  return selectedRequestId;
}

export function setSelectedCoachRequestId(requestId) {
  selectedRequestId = String(requestId || "");
  return selectedRequestId;
}

// Selection transitions belong to the workspace receive boundary, never paint.
export function receiveCoachRequestSelection(model) {
  let id = getSelectedCoachRequestId();
  if (!model.visibleRequest(id)) id = setSelectedCoachRequestId(model.requests[0]?.id || "");
  return model.visibleRequest(id);
}

// Transient command state only; business status remains owned by the projection.
const busyRequestIds = new Set();
export function setCoachRequestBusy(requestId, busy) {
  if (busy) busyRequestIds.add(requestId);
  else busyRequestIds.delete(requestId);
}
export const isCoachRequestBusy = requestId => busyRequestIds.has(requestId);
