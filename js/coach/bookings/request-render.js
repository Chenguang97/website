import { ConversationEntries, ConversationSystemEvent } from "../../ui/conversation-view.mjs";
import { h, Fragment, renderInto } from "../../ui/react.js";
import { coachUsesService, coachCanManage } from "../service-controller.js";
import { canAcceptBookingRequest } from "../../domain/booking-requests.mjs";
import { lessonDisplayLabel, lessonDisplayName } from "../../domain/lesson-catalog.mjs";
import { captureCoachBookingReadModel } from "./read-model.js";
import { formatLocationLabel } from "../../ui/display.js";
import { followConversation } from "../../ui/conversation-scroll.js";
import { coachElements as elements } from "../../dom/coach-elements.js";
import { isCoachRequestBusy, getSelectedCoachRequestId } from "./request-state.js";
import { coachRequestTypeLabel, coachRequestStatusLabel, coachRequestStateLabel, coachRequestResultLabel } from "./request-view.mjs";
const systemEventLabels = {
  "proposal-created": "提出了新的具体方案",
  "proposal-accepted": "接受了当前方案",
  "request-extended": "延长了商议有效期",
  "request-ended": "结束了商议",
  "request-expired": "商议已到期",
  "proposal-time-conflict": "当前方案的时段发生冲突"
};
function formatDateTime(value, clock) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", ...clock.service ? { timeZone: clock.timeZone } : {} }).format(new Date(value));
}
function getActionLabel(request, model) {
  return coachRequestStateLabel(request, model.request(request).status);
}
function updatePendingBadge(element, count) {
  const label = count > 99 ? "99+" : count > 0 ? String(count) : "";
  element.hidden = !label;
  element.textContent = label;
}
function renderRequestRecord(request, model) {
  const proposal = request.proposal;
  const conflict = model.request(request).conflict;
  const selected = request.id === getSelectedCoachRequestId();
  const facts = model.request(request);
  const updatedAt = facts.status === "negotiating" ? facts.activityTime : facts.terminalTime;
  const needsResponse = model.request(request).status === "negotiating" && request.waitingFor === "coach";
  return h(
    "button",
    { key: request.id, className: `coach-request-record ${selected ? "is-selected" : ""} ${conflict ? "has-conflict" : ""} ${needsResponse ? "needs-response" : ""}`, type: "button", "data-request-id": request.id, "aria-pressed": selected },
    h("span", { className: "coach-request-record-heading" },
      h("strong", null, request.student?.name || "学生"),
      h("b", null, getActionLabel(request, model))),
    " ", h("small", { className: "coach-request-record-course" }, `${coachRequestTypeLabel(request)} \xB7 ${lessonDisplayName(proposal.lessonName, "课程待定")}`),
    " ", h("span", { className: "coach-request-record-preview" }, request.note || `${proposal.date} ${proposal.start}–${proposal.end}`),
    " ", (conflict || updatedAt) && h("span", { className: "coach-request-record-meta" }, conflict && h("em", null,
      h("svg", { viewBox: "0 0 24 24", fill: "none", "aria-hidden": true },
      h("path", { d: "m12 3 10 18H2L12 3Z", stroke: "currentColor", strokeWidth: 1.8, strokeLinejoin: "round" }),
      h("path", { d: "M12 9v5m0 3v.1", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" })), "时段冲突"), updatedAt && h("time", { dateTime: updatedAt, title: facts.status === "negotiating" ? "最近更新" : "结束时间" }, formatDateTime(updatedAt, model.clock)))
  , " ");
}
function renderConversation(request, model) {
  const messages = [];
  if (request.note) {
    messages.push({ type: "message", actorRole: request.proposerRole || "student", actorName: request.proposerRole === "coach" ? "我" : request.student?.name || "学生", message: request.note, at: request.createdAt });
  }
  messages.push(...(request.events || []).filter((event) => event.type === "message" || systemEventLabels[event.type]));
  if (!messages.length) return h("p", { className: "empty-state compact-empty" }, "暂无交流记录");
  const entries = [];
  for (const event of messages) {
    const previous = entries.at(-1);
    if (event.type === "proposal-time-conflict" && previous?.[0].type === event.type) previous.push(event);
    else entries.push([event]);
  }
  const viewEntries = entries.map((events, index) => {
    const event = events[0];
    if (events.length > 1) return { kind: "element", element: h(ConflictEventGroup, { key: `${event.at}:${index}`, events, model, request }) };
    if (event.type !== "message") return { ...systemEntry(event, model, request), key: `${event.at}:${index}` };
    const own = event.actorRole === "coach";
    return { kind: "message", own, name: own ? "我" : event.actorName || request.student?.name || "学生", text: event.message, at: event.at, timeLabel: formatDateTime(event.at, model.clock), key: `${event.at}:${index}` };
  });
  return h(ConversationEntries, { entries: viewEntries });
}
function systemEventActor(event, request) {
  if (event.actorRole === "coach") return "我";
  if (event.actorRole === "student") return event.actorName || request.student?.name || "学生";
  return "";
}
function systemEntry(event, model, request) {
  const actor = systemEventActor(event, request), label = systemEventLabels[event.type];
  const text = !actor ? label : actor === "我" ? `我${label}` : `${actor} ${label}`;
  return { kind: "system", className: "coach-request-system-event", text, at: event.at, timeLabel: formatDateTime(event.at, model.clock) };
}
function renderRequestDetail(request, model) {
  if (!request) {
    elements.coachRequestEmpty.hidden = false;
    elements.coachRequestDetailContent.hidden = true;
    elements.coachRequestEmpty.querySelector("strong").textContent = "暂无商议记录";
    elements.coachRequestEmpty.querySelector("p").textContent = model.historyRequests.length ? "新的特殊约课或预约修改请求会显示在这里；已结束的请求可在左侧「历史请求」中查看。" : "新的特殊约课或预约修改请求会显示在这里。";
    return;
  }
  const proposal = request.proposal;
  const status = model.request(request).status;
  const conflict = model.request(request).conflict;
  const negotiating = status === "negotiating" && coachCanManage();
  const busy = isCoachRequestBusy(request.id);
  elements.coachRequestEmpty.hidden = true;
  elements.coachRequestDetailContent.hidden = false;
  elements.coachRequestDialogTitle.textContent = request.student?.name || "学生";
  elements.coachRequestType.textContent = coachRequestTypeLabel(request);
  const open = status === "negotiating";
  elements.coachRequestStatus.textContent = coachRequestStatusLabel(request, status);
  elements.coachRequestStatus.hidden = open;
  elements.coachRequestActionLabel.textContent = open ? getActionLabel(request, model) : "";
  elements.coachRequestActionLabel.hidden = !open;
  elements.coachRequestActionLabel.classList.toggle("needs-response", negotiating && request.waitingFor === "coach");
  elements.coachRequestExpiry.textContent = request.expiresAt ? `有效至 ${formatDateTime(request.expiresAt, model.clock)}` : "";
  const fact = (label, value) => h("div", { key: label },
      h("span", null, label),
      h("strong", null, value));
  renderInto(elements.coachRequestSummary,
      h(
    Fragment,
    null,
    fact("希望时间", `${proposal.date} ${proposal.start}–${proposal.end}`),
    " ", fact("希望地点", formatLocationLabel(proposal.location)),
    " ", fact("课程", proposal.duration ? lessonDisplayLabel(proposal.lessonName, proposal.duration, "课程待定") : `${lessonDisplayName(proposal.lessonName, "课程待定")} \xB7 —分钟`),
    " ", fact("参考费用", `$${proposal.price}`),
    " ", request.bookingId && h("div", { className: "coach-request-booking-link" },
      h("span", null, "关联预约"),
      h("button", { className: "coach-request-text-action", type: "button", "data-request-booking-id": request.bookingId }, "查看原预约")),
    " ", negotiating && h("p", { className: "coach-request-rule-note" }, request.type === "booking-change" ? "原预约继续保留；新方案尚未生效，拟调整的时段不保留。" : "尚未形成预约，拟预约时段不保留。"),
    " ", coachRequestResultLabel(request, status) && h("p", { className: "coach-request-rule-note" }, coachRequestResultLabel(request, status)),
    " ", request.endedBy && fact("结束记录", `${request.endedBy.name || request.endedBy.role} 主动结束`)
  ));
  elements.coachRequestConflict.hidden = !conflict;
  elements.coachRequestConflict.textContent = conflict ? "当前方案时段已有预约，暂时不能接受；请调整方案后继续商议。" : "";
  renderInto(elements.coachRequestConversation,
      h(Fragment, { key: request.id }, renderConversation(request, model)));
  followConversation(elements.coachRequestConversation, request.id);
  if (!negotiating) elements.coachRequestProposalFields.hidden = true;
  elements.coachRequestProposalFields.disabled = !negotiating || busy;
  elements.coachRequestReply.disabled = !negotiating || busy;
  for (const button of [
    elements.sendCoachRequestReply,
    elements.extendCoachRequest,
    elements.endCoachRequest,
    elements.counterCoachRequest,
    elements.openCoachRequestProposal
  ]) button.disabled = !negotiating || busy;
  elements.endCoachRequest.textContent = "拒绝请求";
  elements.coachRequestReply.parentElement.hidden = !negotiating;
  elements.acceptCoachRequest.hidden = !negotiating || !canAcceptBookingRequest(request, "coach", model.clock.at);
  const needsConcreteRink = !proposal?.location || proposal.location === "Any served rink";
  elements.acceptCoachRequest.disabled = !negotiating || busy || Boolean(conflict) || needsConcreteRink;
  const acceptHint = negotiating && !elements.acceptCoachRequest.hidden && needsConcreteRink ? "学生未指定具体冰场，请先「提出具体方案」选择冰场，再接受。" : "";
  elements.coachRequestAcceptHint.textContent = acceptHint;
  elements.coachRequestAcceptHint.hidden = !acceptHint;
  if (!negotiating) elements.openCoachRequestProposal.hidden = true;
  elements.extendCoachRequest.hidden = !negotiating;
  elements.endCoachRequest.hidden = !negotiating;
}
function renderCoachBookingRequests(model = captureCoachBookingReadModel()) {
  const modeNote = elements.coachRequestWorkspace.querySelector("[data-coach-request-mode-note]");
  if (modeNote) modeNote.hidden = coachUsesService();
  updatePendingBadge(elements.coachPendingBadge, model.pendingCount);
  updatePendingBadge(elements.coachRequestNavBadge, model.pendingCount);
  elements.coachRequestScopeCount.textContent = String(model.currentRequestCount);
  elements.coachRequestScopeCount.setAttribute("aria-label", `${model.currentRequestCount} 个当前请求`);
  elements.coachRequestAllCount.textContent = String(model.currentRequestCount);
  elements.coachRequestStudentCount.textContent = String(model.studentWaitingCount);
  elements.coachRequestFilterBadge.hidden = false;
  elements.coachRequestFilterBadge.textContent = String(model.visiblePendingCount);
  elements.coachRequestFilterBadge.classList.toggle("has-action", model.visiblePendingCount > 0);
  elements.coachRequestFilters.forEach((button) => {
    const active = button.dataset.requestFilter === model.requestFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const requests = model.requests;
  const selectedId = getSelectedCoachRequestId();
  renderInto(elements.coachRequestRecords,
      h(Fragment, null, requests.length ? requests.map((request) => renderRequestRecord(request, model)) : h("p", { className: "empty-state compact-empty" }, "此筛选下暂无商议记录")));
  const enteredHistory = model.historyRequests.some((request) => request.id === selectedId) && elements.coachRequestHistoryRecords.querySelector(".is-selected")?.dataset.requestId !== selectedId;
  if (enteredHistory) elements.coachRequestHistory.open = true;
  const historyRecords = model.historyRequests.map((request) => renderRequestRecord(request, model));
  elements.coachRequestHistory.hidden = !model.historyRequests.length;
  elements.coachRequestHistoryCount.textContent = String(model.historyRequests.length);
  elements.coachRequestHistoryCount.setAttribute("aria-label", `${model.historyRequests.length} 个历史请求`);
  renderInto(elements.coachRequestHistoryRecords,
      h(Fragment, null, historyRecords));
  renderRequestDetail(model.visibleRequest(selectedId), model);
}
function ConflictEventGroup({ events, model, request }) {
  return h(
    "details",
    { className: "coach-request-event-group" },
    h(
      "summary",
      null,
      h("span", null, `时段冲突提醒 \xB7 ${events.length} 次`),
      h(
        "span",
        { className: "coach-request-event-toggle" },
        h("span", { className: "when-closed" }, "展开详情"),
        h("span", { className: "when-open" }, "收起详情"),
        h(
          "svg",
          { className: "control-chevron", viewBox: "0 0 16 16", "aria-hidden": true },
          h("path", { d: "m3 6 5 5 5-5" })
        )
      )
    ),
    h("div", null, events.map((event, index) => h(ConversationSystemEvent, { ...systemEntry(event, model, request), key: index })))
  );
}
export {
  renderCoachBookingRequests
};
