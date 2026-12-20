import { coachUsesService, coachCanManage } from "../service-controller.js";
import { runCoachBookingCommand } from "./service-commands.js";
import { captureProductClock } from "../../core/product-clock.js";
import { synchronizeCoachBookingRequests } from "./request-sync.js";
import { currentCoachId } from "../../core/config.js";
import {
  acceptCoachBookingRequest,
  addCoachBookingRequestMessageResult,
  counterCoachBookingRequestResult,
  endCoachBookingRequestResult,
  extendCoachBookingRequestResult,
  getBookingRequest,
} from "../../core/booking-requests.js";
import { readProfileState, readScheduleState } from "../../core/state.js";
import { canAcceptBookingRequest, getBookingRequestStatus } from "../../domain/booking-requests.mjs";
import { openBookingDetails } from "../../ui/booking-details.js";
import { confirmEndNegotiation, openConfirmDialog } from "../../ui/confirm-dialog.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { activateBookingSection, activateCoachPanel } from "../navigation.js";
import { afterDiscardingProfileChanges } from "../profile/save-controller.js";
import { receiveCoachBookingChanges } from "./refresh.js";
import {
  receiveCoachBookingRequests,
  chooseCoachBookingRequest,
  resetCoachRequestEditor,
} from "./request-editor.js";
import { isCoachRequestBusy, setCoachRequestBusy, getCoachRequestFilter, setCoachRequestFilter, setSelectedCoachRequestId } from "./request-state.js";
import { captureCoachBookingReadModel } from "./read-model.js";
import { previewCoachScheduledBooking } from "../../core/scheduling-rules.js";
import { clearCoachBookingStudentFilter, closeCoachBookingFilter, renderAppliedCoachBookingStudentFilter } from "./controls.js";

function selectRequestFilter(filter) {
  closeCoachBookingFilter();
  setCoachRequestFilter(filter);
}

// Reveal the same thread after an acknowledged operation. Replies can change
// response party and terminal results move to history; neither should discard
// the conversation by silently selecting a different record.
function revealRequestOutcome(requestId) {
  const request = getBookingRequest(requestId);
  if (!request || request.coachId !== currentCoachId) return;
  if (!captureCoachBookingReadModel().visibleRequest(requestId)) selectRequestFilter("all");
  setSelectedCoachRequestId(requestId);
}

function refreshRequests(message = "", { reset = false } = {}) {
  const requestId = elements.coachRequestId.value;
  synchronizeCoachBookingRequests();
  revealRequestOutcome(requestId);
  receiveCoachBookingChanges({ resetRequest: reset });
  elements.coachRequestMessage.textContent = message;
}

export function openCoachRequestWorkspace(requestId = "", { filter = requestId ? "all" : "coach", clearStudentFilter = true } = {}) {
  if (!coachUsesService()) synchronizeCoachBookingRequests();
  if (!coachCanManage()) return;
  afterDiscardingProfileChanges(() => showCoachRequestWorkspace(requestId, { filter, clearStudentFilter }));
}

function showCoachRequestWorkspace(requestId, { filter, clearStudentFilter }) {
  const request = requestId ? getBookingRequest(requestId) : null;
  selectRequestFilter(request && getBookingRequestStatus(request) !== "negotiating" ? "all" : filter || getCoachRequestFilter());
  activateCoachPanel("bookingsPanel");
  activateBookingSection("coachRequestWorkspace");
  const bookingDialog = document.querySelector("#bookingDetailsDialog");
  if (bookingDialog?.open) bookingDialog.close();
  if (clearStudentFilter) clearCoachBookingStudentFilter();
  if (requestId) setSelectedCoachRequestId(requestId);
  resetCoachRequestEditor();
}

export function openCoachRequestSection() {
  openCoachRequestWorkspace("", { filter: null, clearStudentFilter: false });
}

export function handleCoachRequestRecordClick(event) {
  const target = event.target.closest("[data-request-id]");
  if (!target) return;
  if (elements.coachRequestWorkspace.hidden) openCoachRequestWorkspace(target.dataset.requestId);
  else chooseCoachBookingRequest(target.dataset.requestId);
}

export function filterCoachRequests(event) {
  selectRequestFilter(event.currentTarget.dataset.requestFilter);
  renderAppliedCoachBookingStudentFilter();
}

export function openCoachRequestOriginalBooking(event) {
  const snapshot = readScheduleState();
  const trigger = event.target.closest("[data-request-booking-id]");
  if (!trigger || !snapshot.slots.some((slot) => slot.id === trigger.dataset.requestBookingId && slot.coachId === currentCoachId)) return;
  openBookingDetails(trigger.dataset.requestBookingId);
}

export function openCoachRequestProposal() {
  elements.coachRequestProposalFields.hidden = false;
  elements.openCoachRequestProposal.hidden = true;
  elements.coachRequestDate.focus();
}

export function cancelCoachRequestProposal() {
  resetCoachRequestEditor();
}

export function sendCoachRequestReply() {
  if (!actionableCoachRequest()) return;
  const message = elements.coachRequestReply.value.trim();
  if (!message) {
    elements.coachRequestMessage.textContent = "请输入回复内容。";
    elements.coachRequestReply.focus();
    return;
  }
  if (coachUsesService()) return requestCommand('message-request', { message }, '回复已保存，未发送外部通知。', () => {
    if (elements.coachRequestReply.value.trim() === message) elements.coachRequestReply.value = '';
  });
  const profileState = readProfileState(currentCoachId);
  const coachName = (profileState.draft || profileState.saved)?.name || "Maya Chen";
  const result = addCoachBookingRequestMessageResult(elements.coachRequestId.value, coachName, message);
  if (!result.ok) {
    elements.coachRequestMessage.textContent = "回复未保存，请检查商议状态或稍后重试。输入已保留。";
    return;
  }
  if (elements.coachRequestReply.value.trim() === message) elements.coachRequestReply.value = "";
  refreshRequests("回复已保存，等待学生回应；未发送通知。");
}

export function extendCurrentCoachRequest() {
  if (!actionableCoachRequest()) return;
  if (coachUsesService()) return requestCommand('extend-request', {}, '商议已延长；不代表接受，回应方不变。');
  if (!extendCoachBookingRequestResult(elements.coachRequestId.value).ok) {
    elements.coachRequestMessage.textContent = "延长商议未能保存，请重试。";
    return;
  }
  refreshRequests("商议已从现在起延长；不代表接受，回应方不变。");
}

export async function endCurrentCoachRequest() {
  if (!actionableCoachRequest()) return;
  const requestId = elements.coachRequestId.value;
  if (!await confirmEndNegotiation({ title: "拒绝并结束这次商议？" })) return;
  // The thread may have changed or finished while the dialog was open.
  if (elements.coachRequestId.value !== requestId || !actionableCoachRequest()) return;
  if (coachUsesService()) return requestCommand('end-request', {}, '请求已拒绝，记录已保留。');
  const profileState = readProfileState(currentCoachId);
  const coachName = (profileState.draft || profileState.saved)?.name || "Maya Chen";
  if (!endCoachBookingRequestResult(elements.coachRequestId.value, coachName).ok) {
    elements.coachRequestMessage.textContent = "结束商议未能保存，原状态已保留，请重试。";
    return;
  }
  refreshRequests("请求已拒绝，记录已保留；未发送通知。");
}

export function counterCurrentCoachRequest() {
  if (!actionableCoachRequest()) return;
  const proposal = {
    date: elements.coachRequestDate.value,
    start: elements.coachRequestStart.value,
    end: elements.coachRequestEnd.value,
    location: elements.coachRequestLocation.value.trim(),
    price: Number(elements.coachRequestPrice.value),
  };
  let start, end, clock;
  try {
    clock = captureProductClock();
    start = clock.instant ? clock.instant(proposal.date, proposal.start) : new Date(`${proposal.date}T${proposal.start}`);
    end = clock.instant ? clock.instant(proposal.date, proposal.end) : new Date(`${proposal.date}T${proposal.end}`);
  } catch (error) { elements.coachRequestMessage.textContent = error.message; return; }
  if (!proposal.date || !proposal.location || !Number.isFinite(proposal.price) || end <= start || start <= clock.at) {
    elements.coachRequestMessage.textContent = "请填写未来的有效上课时间、地点和价格。";
    return;
  }
  if (coachUsesService()) return requestCommand('propose-request', { proposal }, '新方案已保存，旧方案的同意已失效；未发送外部通知。');
  if (!counterCoachBookingRequestResult(elements.coachRequestId.value, proposal).ok) {
    elements.coachRequestMessage.textContent = "新方案未能保存，输入已保留，请重试。";
    return;
  }
  refreshRequests("新方案已保存，旧方案的同意已失效；等待学生回应，未发送通知。", { reset: true });
}

export async function acceptCurrentCoachRequest() {
  if (!coachUsesService()) synchronizeCoachBookingRequests();
  const requestId = elements.coachRequestId.value;
  const request = getBookingRequest(requestId);
  if (!actionableCoachRequest() || !canAcceptBookingRequest(request, "coach", captureProductClock().at)) return;
  if (request) {
    const preview = previewCoachScheduledBooking({ ...request.proposal, id: request.bookingId || `request-${request.id}`, replacesBookingId: request.bookingId, coachId: request.coachId });
    if (!preview.allowed) { refreshRequests(preview.message); return; }
    if (preview.requiresConfirmation) {
      const confirmed = await openConfirmDialog({
        title: `确认接受 ${request.proposal.date} ${request.proposal.start}–${request.proposal.end} 在 ${request.proposal.location} 的课程？`,
        message: `将同步收紧 ${preview.closedMinutes} 分钟不再可行的开放时间，并更新必要通勤。${preview.lunch?.length ? `\n午餐保留：${preview.lunch.map((block) => `${block.start}–${block.end}`).join("、")}` : ""}\n剩余开放地点的优化将先提供建议，不自动发布。`,
        cancelLabel: "返回",
        confirmLabel: "确认接受",
      });
      // The request on screen may have changed while the dialog was open.
      if (!confirmed || elements.coachRequestId.value !== requestId || !actionableCoachRequest()
        || getBookingRequest(requestId)?.proposal?.version !== request.proposal.version) return;
    }
  }
  if (coachUsesService()) {
    if (!request) return;
    return requestCommand('accept-request', { proposalVersion: request.proposal.version }, '接受结果已确认，请以最新预约记录为准。');
  }
  const result = acceptCoachBookingRequest(requestId);
  if (!result.accepted) {
    refreshRequests(result.message || (result.reason === "conflict" ? "当前时段已被预约，不能接受；请提交其他时间的新方案。" : "当前请求不需要教练回应。"));
    return;
  }
  refreshRequests("双方已同意，方案已生效；未发送通知。");
}

function actionableCoachRequest() {
  if (!coachUsesService()) synchronizeCoachBookingRequests();
  const request = getBookingRequest(elements.coachRequestId.value);
  if (!coachCanManage() || request?.coachId !== currentCoachId || isCoachRequestBusy(request.id)) return null;
  if (getBookingRequestStatus(request, captureProductClock().at) !== "negotiating") {
    // The other party (or expiry) finished it since this view was painted.
    receiveCoachBookingRequests();
    elements.coachRequestMessage.textContent = "请求已结束，无法继续操作；记录已保留在历史请求中。";
    return null;
  }
  return request;
}

function requestCommand(type, fields, message, success) {
  if (!actionableCoachRequest()) return;
  const requestId = elements.coachRequestId.value;
  return runCoachBookingCommand(type, { requestId, ...fields }, {
    key: `request:${requestId}`,
    busy(value) {
      setCoachRequestBusy(requestId, value);
      if (elements.coachRequestId.value !== requestId) return;
      receiveCoachBookingRequests();
    },
    success() {
      // Do not steal focus/selection if the coach chose another thread while
      // this command was pending. Its own projection will still update.
      if (elements.coachRequestId.value !== requestId) return;
      revealRequestOutcome(requestId);
      receiveCoachBookingChanges();
      success?.();
      elements.coachRequestMessage.textContent = message;
    },
    failure(receipt) { if (elements.coachRequestId.value === requestId) elements.coachRequestMessage.textContent = receipt.message || '结果未确认，输入已保留。'; },
    message,
  });
}
