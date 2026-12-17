const typeLabels = { "special-booking": "特殊约课", "new-booking": "特殊约课", "booking-change": "预约调整" };
export const coachRequestTypeLabel = request => typeLabels[request.type] || "特殊约课";
export function coachRequestStatusLabel(request, status) {
  if (status === "ended" && request.endedBy?.role === "coach") return "已拒绝";
  return { negotiating: "商议中", agreed: "已达成", expired: "商议已到期", ended: "商议已结束" }[status] || status;
}
// The one status text shown for a request anywhere on the coach page: who must
// respond while open, otherwise its outcome.
export function coachRequestStateLabel(request, status) {
  if (status !== "negotiating") return coachRequestStatusLabel(request, status);
  return request.waitingFor === "coach" ? "等我回应" : "等待学生回应";
}
export function coachRequestResultLabel(request, status) {
  if (status === "agreed" && request.demoHistoryExample) return "本地 Demo 历史示例：双方已接受此方案。";
  if (status === "agreed") return request.bookingId ? "调整已生效，请查看最新预约。" : "已形成预约，请查看预约记录。";
  if (status === "ended") return request.bookingId ? "请求已结束，原预约未因本请求改变。" : "请求已结束，未形成预约。";
  if (status === "expired") return request.bookingId ? "请求已到期，原预约未因本请求改变。" : "请求已到期，未形成预约。";
  return "";
}
