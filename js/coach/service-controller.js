import { renderCoachView } from './react-view.js';
import { readServiceContext, readServiceSession } from '../core/config.js';
import { refreshServiceState, retryServiceOperation } from '../service/operations.js';
import { loginDestination } from '../service/navigation.js';
import { createControlScope } from '../ui/control-lifecycle.js';

export const coachUsesService = () => readServiceContext().service === true;
export const coachCanManage = () => !coachUsesService() || !readServiceContext().reloadRequired && readServiceSession()?.user?.role === 'coach' && readServiceSession()?.user?.status === 'active';
let owner = null;
const pending = new Map();
function actorScope() {
  const user = readServiceSession()?.user;
  return JSON.stringify([user?.id || null, user?.role || null, user?.coachId || null]);
}
function currentActor(item) { return item.actor === actorScope() && !readServiceContext().reloadRequired; }
function currentView(item) { return item.view?.owner === owner && owner?.active ? item.view.options : null; }

function message(text, error = false) {
  const node = document.getElementById('coachServiceMessage');
  if (!node) return;
  renderCoachView(node, text);
  node.dataset.tone = error ? 'error' : 'status';
}
function identityFailure(receipt) {
  if (!receipt.requiresAuth && !receipt.reload && !['actor', 'identity-changed', 'session-expired', 'service-timezone-unavailable'].includes(receipt.code)) return false;
  message(receipt.message || '账号或服务数据已变化，请重新载入。', true);
  const link = document.getElementById('coachServiceReload');
  if (link) {
    link.hidden = false;
    link.href = receipt.requiresAuth ? loginDestination('coach', location) : location.href;
    renderCoachView(link, receipt.requiresAuth ? '重新登录' : '重新载入');
  }
  return true;
}
function updateRetry() {
  const button = document.getElementById('coachServiceRetry');
  if (button) button.hidden = ![...pending.values()].some(item => currentActor(item) && !item.running && item.receipt?.operation);
}
async function settle(key, item, execute) {
  item.running = true;
  updateRetry();
  currentView(item)?.busy?.(true);
  try {
    const receipt = await execute();
    item.receipt = receipt;
    const success = receipt.ok && receipt.applied !== false;
    const rejected = !success && receipt.committed !== true && receipt.committed !== 'unknown' && !receipt.retryable;
    if (success || rejected) pending.delete(key);
    // Operation accounting is independent of a mounted view. This recorder is
    // actor-scoped, contains business receipt facts only, and never owns DOM.
    if (!item.recorded && (receipt.ok || receipt.committed === true) && currentActor(item)) {
      item.recordReceipt?.(receipt);
      item.recorded = true;
    }
    const options = currentView(item);
    if (!options) {
      // A new mount projects confirmed owner facts with its own refresh contract;
      // it never inherits retired success/failure/busy/focus callbacks.
      if (currentActor(item) && owner?.active) {
        if (success) owner.refresh();
        else if (receipt.status === 409 && receipt.committed !== 'unknown') await refreshCoachService();
      }
      return receipt;
    }
    if (identityFailure(receipt)) {
      options.failure?.(receipt);
      return receipt;
    }
    if (!currentActor(item)) return receipt;
    if (success) {
      options.success?.(receipt);
      message(options.message || '操作已保存到服务。');
    } else if (receipt.committed === true) {
      message('已提交到服务，本地视图尚待同步。请刷新；不要重复提交。', true);
      options.failure?.(receipt);
    } else {
      if (receipt.status === 409 && receipt.committed !== 'unknown') {
        // Rebase facts; never replay a rejected conflict with a new key.
        const refreshed = await refreshCoachService();
        if (!currentView(item) || refreshed.reload || refreshed.requiresAuth) return receipt;
      }
      message(receipt.committed === 'unknown' ? '服务结果尚未确认，请使用「重试上次操作」确认原操作，勿重复提交。' : receipt.message || '操作未完成，输入已保留。', true);
      options.failure?.(receipt);
    }
    return receipt;
  } catch (error) {
    if (currentActor(item) && currentView(item)) message(error.message || '操作结果未确认，请刷新检查。', true);
    return { ok: false, code: 'controller', message: error.message };
  } finally {
    item.running = false;
    if (currentActor(item)) currentView(item)?.busy?.(false);
    if (owner?.active) updateRetry();
  }
}
export function runCoachServiceOperation(key, execute, options = {}) {
  const actor = actorScope(), operationKey = JSON.stringify([actor, key]);
  if (pending.has(operationKey)) {
    message('此操作正在等待或需要确认结果，请先重试原操作。', true);
    return Promise.resolve({ ok: false, code: 'pending' });
  }
  const { recordReceipt, ...viewOptions } = options;
  const item = { actor, view: owner?.active ? { owner, options: viewOptions } : null,
    recordReceipt, recorded: false, running: false, receipt: null };
  pending.set(operationKey, item);
  return settle(operationKey, item, execute);
}
export async function refreshCoachService() {
  if (!coachUsesService()) return { ok: true };
  const current = owner;
  if (!current?.active) return { ok: false, code: 'unmounted', message: '页面已关闭，请重新载入。' };
  if (current.refreshPromise) return current.refreshPromise;
  const promise = (async () => {
    const receipt = await refreshServiceState();
    if (owner === current && current?.active) {
      if (!identityFailure(receipt)) {
        if (receipt.ok && receipt.applied !== false) { current.refresh(); message('已刷新服务数据，本地草稿已保留。'); }
        else message(receipt.message || '刷新失败，当前输入已保留。', true);
      }
    }
    return receipt;
  })().finally(() => { if (current.refreshPromise === promise) current.refreshPromise = null; });
  current.refreshPromise = promise;
  return promise;
}
export function initializeCoachServiceController(refresh) {
  if (owner) return owner;
  const scope = createControlScope();
  const controller = { active: true, refresh, destroy() {
    if (!controller.active) return;
    for (const item of pending.values()) if (item.view?.owner === controller) {
      if (item.running) item.view.options.busy?.(false);
      item.view = null; // Release all retired view closures, even for unknown results.
    }
    controller.active = false;
    scope.destroy();
    if (owner === controller) owner = null;
  } };
  owner = controller;
  const area = document.getElementById('coachServiceControls');
  if (area) area.hidden = !coachUsesService();
  scope.listen(document.getElementById('coachServiceRefresh'), 'click', () => refreshCoachService());
  scope.listen(document.getElementById('coachServiceRetry'), 'click', () => {
    const entry = [...pending.entries()].find(([, item]) => currentActor(item) && !item.running && item.receipt?.operation);
    if (!entry) return;
    const [key, item] = entry;
    // The original owner may be destroyed; keep the receipt but do not call its UI callbacks.
    if (item.view?.owner !== controller) {
      item.view = { owner: controller, options: { success: () => controller.refresh(), message: '原操作结果已确认，请检查当前草稿。' } };
    }
    settle(key, item, () => retryServiceOperation(item.receipt));
  });
  updateRetry();
  return controller;
}
