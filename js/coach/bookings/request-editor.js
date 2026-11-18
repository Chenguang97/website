import { captureCoachBookingReadModel } from "./read-model.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { receiveCoachRequestSelection, setSelectedCoachRequestId } from "./request-state.js";
import { renderCoachBookingRequests } from "./request-render.js";

// The native form is the raw editor (including IME/autofill without events).
// Only a selection transition or an explicit reset writes its values. Receiving
// new facts for the same request keeps the very same input nodes and selection.
let projectedRequestId = "";
function resetRequestInputs(request) {
  projectedRequestId = request?.id || "";
  elements.coachRequestId.value = projectedRequestId;
  if (request) {
    const proposal = request.proposal;
    for (const [field, value] of Object.entries({ Date: proposal.date, Start: proposal.start,
      End: proposal.end, Location: proposal.location, Price: proposal.price })) {
      elements[`coachRequest${field}`].value = value;
    }
  }
  elements.coachRequestReply.value = "";
  elements.coachRequestMessage.textContent = "";
  elements.coachRequestProposalFields.hidden = true;
  elements.openCoachRequestProposal.hidden = !request;
}
export function receiveCoachBookingRequests(model = captureCoachBookingReadModel(), { reset = false } = {}) {
  const request = receiveCoachRequestSelection(model);
  if (reset || (request?.id || "") !== projectedRequestId) resetRequestInputs(request);
  renderCoachBookingRequests(model);
}
export function chooseCoachBookingRequest(requestId) {
  const model = captureCoachBookingReadModel();
  if (!model.visibleRequest(requestId)) return;
  setSelectedCoachRequestId(requestId);
  receiveCoachBookingRequests(model, { reset: true });
}
export function resetCoachRequestEditor() {
  receiveCoachBookingRequests(captureCoachBookingReadModel(), { reset: true });
}
