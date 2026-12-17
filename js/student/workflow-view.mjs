import { canAcceptBookingRequest } from "../domain/booking-requests.mjs";
const statuses = { negotiating: '商议中', agreed: '已达成', ended: '已结束', expired: '已到期' };
export function studentRequestStatus(request, now = Date.now()) {
  const status = request.status === 'negotiating' && Date.parse(request.expiresAt) <= now ? 'expired' : request.status;
  return { status, label: status === 'ended' && request.endedBy?.role === 'coach' ? '教练已拒绝' : statuses[status] || '商议记录', negotiating: status === 'negotiating' };
}
export function requestReceiptMessage(receipt) {
  if (!receipt) return '未发送';
  if (receipt.ok && receipt.applied) return '商议已建立，等待对方确认；尚未预约或发送外部通知';
  if (receipt.committed === true) return '服务器已提交，资料待同步；请刷新核对，不要再次创建';
  if (receipt.committed === 'unknown') return '结果待确认，请使用“重试原请求”核对；不要重复发送';
  return `未完成提交：${receipt.message || '请处理上方操作结果'}；此前已建立的商议仍保留`;
}
export const requestRoleLabel = role => ({ student: '学生', coach: '教练', admin: '管理员', system: '系统' }[role] || '参与方');
export const requestEventLabel = type => ({ 'proposal-created': '提出商议方案', 'proposal-accepted': '确认方案', 'request-ended': '结束商议', 'request-extended': '延长商议', 'request-expired': '商议到期', created: '发起商议', proposed: '提出新方案', proposal: '提出新方案', accepted: '确认方案', message: '留言', ended: '结束商议', extended: '延长商议', expired: '商议到期', 'conflict-detected': '方案冲突', 'version-conflict': '方案冲突' }[type] || '状态更新');

// The single status text shown for a request: who must respond while it is
// open, otherwise its outcome.
export function studentRequestStateLabel(request, status = studentRequestStatus(request)) {
  return status.negotiating ? request.waitingFor === 'student' ? '等我回应' : '等待教练' : status.label;
}
export const studentRequestType = request => request.type === 'booking-change' ? '预约调整' : '特殊约课';
export function studentRequestResult(request, status = studentRequestStatus(request)) {
  if (status.status === 'agreed' && request.demoHistoryExample) return '本地 Demo 历史示例：教练已接受此方案。';
  if (status.status === 'agreed') return request.bookingId ? '调整已达成，请在我的预约查看更新。' : '约课已达成，请在我的预约查看课程。';
  if (status.status === 'ended') return request.endedBy?.role === 'coach' ? '教练已拒绝此请求；未因此变更预约。' : '请求已结束；未因此变更预约。';
  if (status.status === 'expired') return '请求已到期；未因此变更预约。';
  return canAcceptBookingRequest(request, 'student') ? '教练提出了新方案，请核对后回应。' : '等待教练处理；确认前不占用新时段，原预约保持不变。';
}
