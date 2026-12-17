import { executeServiceCommand, retryServiceOperation, refreshServiceState } from '../service/operations.js';
import { productClient } from '../service/runtime.js';
import { readServiceOwnerState } from '../core/state.js';

// Serialize student mutations and retain one immutable unresolved operation.
// Never infer that a timeout means the server left the schedule unchanged.
// A definite rejection of the input itself (validation, policy) changes nothing on
// the server, so the student may correct it and resubmit without a sync. Conflicts
// (409 revision/slot changes) and uncertain outcomes still require refresh/retry.
const policyCodes = new Set(['cancellation-policy', 'booking-lead', 'past', 'invalid']);
export const isEditableRejection = receipt => !!receipt && !receipt.ok && receipt.committed === false && !receipt.reload
  && ([400, 403, 422].includes(receipt.status) || policyCodes.has(receipt.code));
export function createStudentCommands({ execute, retry, refresh, readSession, identityCurrent = () => true }) {
  let busy = false, last = null, confirmed = null, generation = 0, callbackGeneration = 0, message = '', callback = null, onChange = () => {}, onProjection = () => {}, active = false, session = null;
  const tokens = [];
  const valid = () => identityCurrent() && session === readSession();
  const emit = () => { if (active) onChange(); };
  function complete() {
    if (!active || !valid() || !last?.ok || !last.applied) return;
    // Facts and undo survive a view rebuild. DOM continuations never cross it.
    const done = callbackGeneration === generation ? callback : null; callback = null;
    confirmed = last;
    const token = last.data?.result?.undoToken;
    if (token && tokens.at(-1) !== token) { tokens.push(token); if (tokens.length > 30) tokens.shift(); }
    if (last.operation?.command.type === 'undo-booking') tokens.pop();
    last = null;
    onProjection(); done?.();
  }
  async function finish(promise) {
    try { last = await promise; }
    catch { last = { ok: false, committed: 'unknown', message: '操作结果尚未确认，请保留此页面并刷新核对。' }; }
    busy = false;
    if (!valid()) { message = '登录状态已变化，请重新载入；之前操作结果须核对。'; emit(); return last; }
    if (last.reload || last.code === 'actor' || last.code === 'session-expired') message = `${last.message} 请重新载入页面。`;
    else if (last.ok) message = last.applied ? '已保存。' : '服务器已提交，尚未同步。请刷新；不要重复提交。';
    else if (last.committed === 'unknown') message = '提交状态不确定。保留了原请求，请使用原请求重试；不要再次创建。';
    else if (isEditableRejection(last)) { last = { ...last, rejected: true }; message = `${last.message || '操作未通过。'} 请修改后重新提交。`; }
    else message = `${last.message || '操作失败。'} 草稿已保留，请同步后检查再提交。`;
    const receipt = last; complete(); emit(); return receipt;
  }
  return {
    read: () => ({ busy, last, confirmed, identityCurrent: valid(), message, canUndo: tokens.length > 0, blocked: busy || (!!last && !last.rejected) || !valid() }),
    mount({ changed, projected }) { generation++; const mountedGeneration = generation; active = true; onChange = changed; onProjection = projected; if (!session) session = readSession(); if (!valid()) message = '账号已变化，请重新载入。'; complete(); emit(); return () => { if (generation !== mountedGeneration) return; active = false; generation++; onChange = () => {}; onProjection = () => {}; }; },
    // A newly opened dialog starts clean: drop a stale input rejection and any
    // settled notice ("已保存。"). Pending/uncertain operations keep their message.
    dismissRejection() {
      if (busy || last && !last.rejected || !message && !last) return;
      last = null; message = ''; emit();
    },
    run(type, payload, done) {
      if (last?.rejected && !busy) last = null;
      if (busy || last || !valid()) { if (!valid()) message = '登录状态已变化，请重新载入。'; emit(); return Promise.resolve({ ok: false, code: 'pending', message: '请先处理上一笔操作或重新载入。' }); }
      busy = true; callback = done; callbackGeneration = generation; message = '正在提交…'; emit();
      return finish(execute(type, payload));
    },
    retry() {
      if (busy || !last?.operation || last.committed !== 'unknown' || !valid()) return Promise.resolve({ ok: false });
      busy = true; message = '正在核对原请求…'; emit(); return finish(retry(last));
    },
    async refresh() {
      if (busy || !valid()) return { ok: false };
      busy = true; message = '正在同步…'; emit();
      let receipt;
      try { receipt = await refresh(); } catch { receipt = { ok: false, message: '同步失败，请检查连接后重试。' }; } finally { busy = false; }
      if (!valid()) { message = '登录状态已变化，请重新载入。'; emit(); return receipt; }
      if (!receipt.ok || receipt.applied === false) message = receipt.message || '同步未完成，请重试或重新载入。';
      else {
        // Refresh cannot establish the outcome of an ambiguous command. Only a
        // confirmed replay can. A definite rejection may be deliberately re-edited.
        const completing = last?.ok && last.committed === true;
        if (completing) { last = { ...last, applied: true }; complete(); }
        else if (last?.committed !== 'unknown') { message = last ? '已同步，保留了输入；请检查后重新提交。' : '已刷新。'; last = null; callback = null; }
        else message = '已同步最新资料，原提交仍待确认，请使用原请求重试。';
        if (!completing) onProjection();
      }
      emit(); return receipt;
    },
    undo() {
      const token = tokens.at(-1);
      return token ? this.run('undo-booking', { token }) : Promise.resolve({ ok: false });
    },
  };
}
export const studentCommands = createStudentCommands({ execute: executeServiceCommand, retry: retryServiceOperation, refresh: refreshServiceState, readSession: () => productClient.readSession(), identityCurrent: () => readServiceOwnerState().identityCurrent });
