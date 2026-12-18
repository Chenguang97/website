import { renderAdminView, releaseAdminViews } from './react-view.js';
import { unmountFrom } from '../ui/react.js';
import { createControlScope } from "../ui/control-lifecycle.js";
import { commandForForm, formResource, loadResource, readControl, replaceOptions, targetFields, writeControl } from "./forms.js";
import { installAdminEditors } from "./editors.js";
import { renderProductFacts } from "./product-render.js";
const signature = value => JSON.stringify(value ?? null);
const identityCodes = new Set(["identity-changed", "session-expired", "session-check-required", "actor", "authentication-required"]);
export function createAdminProductController({ root, port }) {
  const scope = createControlScope(), forms = new Map();
  const byId = id => root.querySelector(`#${id}`);
  const initialIdentity = port.readIdentity();
  let active = true, quarantined = false, refreshing = false, dryRun = null, editors = null;
  const filters = { users: "", records: "" };
  function notice(message, error = false) {
    if (!active) return;
    renderAdminView(byId("adminNotice"), message); byId("adminNotice").dataset.error = String(error);
  }
  function feedback(meta, message, error = false, focus = false) {
    if (!active) return;
    const node = meta.form.querySelector("[data-feedback]");
    renderAdminView(node, message); node.dataset.error = String(error); meta.form.setAttribute("aria-invalid", String(error));
    const focused = meta.form.ownerDocument.activeElement;
    if (focus && (meta.form.contains(focused) || focused === meta.form.ownerDocument.body)
      && (!meta.pending || meta.version === meta.submissionVersion)) node.focus();
  }
  function current(receipt) {
    if (!active || quarantined) return false;
    const identity = port.readIdentity();
    if (identity.actorId !== initialIdentity.actorId || identity.identityCurrent === false || identity.reloadRequired || identity.role && identity.role !== "admin" || receipt?.reload || receipt?.requiresAuth || receipt?.status === 401 || identityCodes.has(receipt?.code)) {
      quarantined = true;
      editors?.disable();
      byId("adminIdentityRecovery").hidden = false;
      byId("adminProduct").querySelectorAll("form, [data-private-records]").forEach(node => {
        node.hidden = true;
        if (node.tagName === "FORM") {
          node.reset();
          for (const field of node.elements) {
            if (field.tagName === "SELECT") { unmountFrom(field); field.replaceChildren(); }
            else if (["INPUT", "TEXTAREA"].includes(field.tagName)) { field.value = ""; if (field.type === "checkbox") field.checked = false; }
          }
          renderAdminView(node.querySelector("[data-result]"), "");
          renderAdminView(node.querySelector("[data-feedback]"), "");
          node.querySelectorAll("[data-editor]").forEach(host => host.replaceChildren());
        }
      });
      for (const id of ["adminSessionPreviewResult", "adminLegacySummary", "adminLegacyFileStatus"]) renderAdminView(byId(id), "");
      for (const id of ["adminUserList", "adminPermissionList", "adminRinkList", "adminSessionList", "adminRecordList"]) { unmountFrom(byId(id)); byId(id).replaceChildren(); }
      root.querySelectorAll("#adminProduct input, #adminProduct select, #adminProduct textarea, #adminProduct button").forEach(field => { field.disabled = field.id !== "adminReload"; });
      notice("身份或登录状态已改变，旧页面已停用。请重新登录或重新载入；未确认操作不能当作失败后重发。", true);
      return false;
    }
    return true;
  }
  function projection() {
    const value = port.readProjection();
    if (!value || value.actorId !== initialIdentity.actorId || !["users", "rinks", "slots", "freestyleSessions", "rinkPermissions", "blockedExceptions"].every(key => Array.isArray(value.data?.[key])) || !value.data.coachProfiles) throw new Error("管理员资料暂不可用，请刷新或重新登录。");
    return value;
  }
  function updateButtons(meta) {
    const blocked = !active || quarantined || meta.pending || meta.filePending;
    meta.form.setAttribute("aria-busy", String(meta.pending));
    meta.form.querySelector('[type="submit"]').disabled = blocked || meta.hardUnknown || meta.syncPending || meta.receipt?.committed === "unknown";
    const retry = meta.form.querySelector("[data-retry]");
    retry.hidden = !(meta.receipt?.operation && (meta.receipt.retryable || meta.receipt.committed === "unknown"));
    retry.disabled = blocked;
    const rebase = meta.form.querySelector("[data-rebase]");
    rebase.hidden = !meta.conflict; rebase.disabled = blocked || meta.needsRefresh || meta.receipt?.committed === "unknown";
    updateImportButton();
  }
  function updateImportButton() {
    const meta = forms.get("legacy");
    if (!meta) return;
    let matched = false;
    if (dryRun?.valid) {
      try { matched = dryRun.revision === projection().revision && dryRun.signature === signature(commandForForm("legacy", meta.form, projection()).payload); }
      catch { matched = false; }
    }
    byId("adminApplyImport").disabled = quarantined || meta.pending || meta.filePending || meta.syncPending || meta.receipt?.committed === "unknown" || !matched || !byId("adminImportConfirm").checked;
  }
  function load(meta, preserve = new Set()) {
    meta.base = loadResource(meta.key, meta.form, projection(), preserve);
    meta.loadedRevision = projection().revision;
    meta.conflict = false; meta.needsRefresh = false;
    if (!preserve.size) meta.changed.clear();
    meta.target = readControl(meta.form, targetFields[meta.key]);
    meta.rinkTarget = readControl(meta.form, "rinkId");
    updateButtons(meta);
  }
  function choices() {
    const data = projection().data;
    const coaches = (data.users || []).filter(user => user.coachId).map(user => [user.coachId, `${user.name}（${user.email}）`]);
    const rinks = (data.rinks || []).map(rink => [rink.id, rink.name]);
    replaceOptions(forms.get("user").form.elements.userId, (data.users || []).map(user => [user.id, `${user.name}（${user.email}）`]));
    for (const key of ["permission", "profile"]) replaceOptions(forms.get(key).form.elements.coachId, coaches);
    replaceOptions(forms.get("permission").form.elements.rinkId, rinks);
    replaceOptions(forms.get("rink").form.elements.id, rinks, { empty: true });
    replaceOptions(forms.get("sessions").form.elements.sessionId, (data.freestyleSessions || []).map(row => [row.id, `${row.name || row.title || "场次"} · ${row.date} ${row.start}–${row.end}`]), { empty: true, emptyLabel: "新建场次" });
    editors?.refreshChoices();
  }
  function showFacts({ initial = false } = {}) {
    const value = projection();
    renderProductFacts(root, value, filters); choices();
    for (const meta of forms.values()) {
      if (initial) { load(meta); continue; }
      const resource = formResource(meta.key, meta.form, value);
      if (signature(resource) !== signature(meta.base)) {
        if (meta.changed.size || meta.pending || meta.receipt?.committed === "unknown") {
          meta.conflict = true;
          if (!meta.pending) feedback(meta, "资料已更新，当前输入仍保留。请核对并合并最新资料并保留已改内容，再重新提交。", true);
        } else load(meta);
      } else meta.loadedRevision = value.revision;
      if (meta.needsRefresh && value.revision > meta.sentRevision) meta.needsRefresh = false;
      if (meta.syncPending && !meta.hardUnknown) { meta.syncPending = false; feedback(meta, "已刷新最新资料。原提交已成功，后续输入仍保留。请核对后再操作。"); }
      updateButtons(meta);
    }
    if (dryRun && dryRun.revision !== value.revision) { dryRun = null; byId("adminImportConfirm").checked = false; updateImportButton(); }
  }
  function details(meta, receipt) {
    const result = receipt.data?.result ?? receipt.details ?? receipt.ownerResult;
    const node = meta.form.querySelector("[data-result]"); node.hidden = result === undefined;
    renderAdminView(node, result === undefined ? "" : JSON.stringify(result, null, 2));
  }
  async function run(meta, { retry = false, apply = false } = {}) {
    if (!current() || meta.pending) return;
    if (meta.filePending) { feedback(meta, "正在读取所选文件，完成后请重新检查导入。", true); return; }
    if (!retry && meta.receipt?.committed === "unknown") { feedback(meta, "上次提交结果未知。只能用原操作重试确认，不能生成新的重复操作。", true, true); return; }
    if (!retry && (meta.hardUnknown || meta.syncPending || meta.conflict)) { feedback(meta, "请先刷新并核对／合并保留的表单输入。", true, true); return; }
    let command;
    try {
      if (!retry) {
        if (!meta.form.reportValidity()) return;
        command = commandForForm(meta.key, meta.form, projection(), { apply });
        if (apply && (!dryRun?.valid || dryRun.signature !== signature({ ...command.payload, dryRun: true }) || dryRun.revision !== projection().revision || !byId("adminImportConfirm").checked)) throw new Error("请先针对相同内容重新检查并明确确认。");
      }
    } catch (error) { feedback(meta, error.message, true, true); return; }
    if (!retry) meta.submissionVersion = meta.version;
    const version = meta.submissionVersion;
    meta.pending = true; meta.sentRevision = projection().revision;
    updateButtons(meta); feedback(meta, retry ? "正在确认上次提交结果…" : "正在保存，您仍可继续编辑。", false);
    try {
      const receipt = await (retry ? port.retry(meta.receipt) : command.type === "admin-save-coach-profile" ? port.saveProfile(command.payload) : port.execute(command.type, command.payload));
      if (!current(receipt)) return;
      meta.receipt = receipt; details(meta, receipt);
      if (receipt.ok !== true) {
        const uncertain = receipt.committed === "unknown";
        meta.conflict = receipt.status === 409 && /revision|conflict|stale/.test(receipt.code || "");
        meta.needsRefresh = meta.conflict;
        feedback(meta, uncertain ? `提交结果未知，可能已保存。请确认上次操作。${receipt.message || ""}` : `未完成：${(receipt.message || "操作未能完成").replaceAll("dryRun", "检查结果")}${meta.conflict ? " 请先刷新，再核对保留的草稿。" : " 输入已保留。"}`, true, true);
        return;
      }
      meta.syncPending = receipt.applied !== true;
      if (!meta.syncPending) {
        // Only the submitted resource may become clean. Later inputs are never rewritten.
        if (version === meta.version) {
          if (meta.key === "rink" && !readControl(meta.form, "id") && receipt.data?.result?.rinkId) {
            choices(); writeControl(meta.form, "id", receipt.data.result.rinkId);
          }
          meta.changed.clear(); load(meta);
        }
        else { meta.base = formResource(meta.key, meta.form, projection()); meta.loadedRevision = projection().revision; meta.conflict = false; }
        showFacts();
      }
      const result = receipt.data?.result;
      if (meta.key === "legacy") {
        if (result?.dryRun === true && result.valid === true && !meta.syncPending) {
          const payload = retry ? receipt.operation?.command?.payload : command.payload;
          dryRun = { valid: true, signature: signature({ ...payload, dryRun: true }), revision: projection().revision };
        } else { dryRun = null; byId("adminImportConfirm").checked = false; }
      }
      const importNotes = {
        "coach-mapping": "请为每位旧教练选择对应教练。", "student-mapping": "所选学生不可关联，请重新选择或保留历史联系人。",
        "profile-exists": "目标教练已有资料，不能覆盖。请核对是否只导入历史记录，或选择尚未建档的教练。",
        "profile-mapping-collision": "多个旧教练不能覆盖同一份教练资料。", "booking-conflict": "历史预约时间与已有预约冲突。",
        "planning-exists": "该教练已有安排，不能被旧资料覆盖。", "request-ownership": "历史请求与对应预约的归属不一致。",
      };
      let message;
      if (meta.syncPending) message = "已保存，但页面尚未更新。请刷新确认，不要重复提交。";
      else if (meta.key === "legacy" && result) {
        const counts = Object.entries(result.counts || {}).map(([key,count]) => `${({slots:"时段／预约",blockedExceptions:"不可预约安排",bookingRequests:"请求",rinks:"冰场",freestyleSessions:"场次"})[key] || "记录"} ${count} 条`).join("，");
        message = result.dryRun ? result.valid ? `检查通过：${counts}。${result.unclaimed || 0} 条历史预约保留未关联。请核对后确认追加。`
          : `检查发现 ${result.issues?.length || 0} 项问题，尚未追加资料。${[...new Set((result.issues || []).map(issue => importNotes[issue.code] || "记录重复或内容冲突，请核对；可展开查看详情。"))].join(" ")}`
          : `已追加：${counts}。历史联系人按您的选择保留。`;
      } else message = `已保存。${version !== meta.version ? "刚才继续输入的修改仍保留，请检查后再保存。" : ""}${receipt.stale ? "已显示最新资料。" : ""}`;
      feedback(meta, message, meta.syncPending || result?.valid === false);
    } catch {
      if (!current()) return;
      // Operations normally return typed receipts. Unexpected failures must not invite a new id.
      meta.syncPending = true; meta.hardUnknown = true;
      byId("adminIdentityRecovery").hidden = false;
      feedback(meta, "未能取得完整回执，结果可能已提交。请刷新并重新载入确认，不要重复提交。", true, true);
    } finally { meta.pending = false; if (active && !quarantined) updateButtons(meta); }
  }
  async function refresh() {
    if (!current() || refreshing) return;
    refreshing = true; byId("adminRefresh").disabled = true; notice("正在刷新资料，表单输入将保留…");
    try {
      const receipt = await port.refresh();
      if (!current(receipt)) return;
      if (receipt.ok !== true || receipt.applied !== true) { notice(`刷新未完成：${receipt.message || receipt.ownerResult?.message || receipt.code || "页面未能更新"}。当前输入保留。`, true); return; }
      showFacts(); notice("已刷新资料。请核对保留的输入；结果未知的提交仍需确认上次操作。");
    } catch { if (current()) notice("刷新连接失败，草稿保留；没有切换到示例数据。", true); }
    finally { refreshing = false; if (active && !quarantined) byId("adminRefresh").disabled = false; }
  }
  projection(); // Reject an incomplete management projection before installing listeners.
  for (const form of root.querySelectorAll("[data-admin-form]")) {
    const meta = { key: form.dataset.adminForm, form, changed: new Set(), version: 0, pending: false, receipt: null, syncPending: false, conflict: false, needsRefresh: false };
    forms.set(meta.key, meta);
    const feedbackNode = form.querySelector("[data-feedback]");
    feedbackNode.id = `admin-${meta.key}-feedback`; form.setAttribute("aria-describedby", feedbackNode.id);
    scope.listen(form.querySelector("[data-discard]"), "click", () => {
      if (!current() || meta.pending || meta.syncPending || meta.receipt?.committed === "unknown") { feedback(meta, "请先确认在途操作，不能用放弃草稿隐藏未知提交。", true); return; }
      meta.changed.clear(); meta.receipt = null; meta.version++;
      if (meta.key === "sessions") writeControl(form, "sessions", "[]");
      if (meta.key === "sessionBatch") writeControl(form, "sessionsBatch", "[]");
      if (meta.key === "legacy") {
        writeControl(form, "source", ""); writeControl(form, "coachMapping", "{}"); writeControl(form, "studentMapping", "{}");
        dryRun = null; byId("adminImportConfirm").checked = false;
      }
      load(meta); feedback(meta, "仅放弃了本表单草稿并载入最新资料；没有删除服务器资料。");
    });
    scope.listen(form, "submit", event => { event.preventDefault(); void run(meta); });
    for (const eventType of ["input", "change"]) scope.listen(form, eventType, event => {
      if (!current()) return;
      const name = event.target.name;
      if (!name) return;
      const targetControl = name === targetFields[meta.key] || meta.key === "permission" && name === "rinkId";
      if (targetControl && eventType !== "change") return;
      if (targetControl) {
        if (meta.changed.size || meta.pending || meta.receipt?.committed === "unknown" || meta.syncPending) { writeControl(form, targetFields[meta.key], meta.target); if (meta.key === "permission") writeControl(form, "rinkId", meta.rinkTarget); feedback(meta, "当前目标仍有草稿或在途操作。请先保存／确认，或明确放弃草稿，再切换管理对象。", true); return; }
        meta.receipt = null; meta.version++; load(meta); feedback(meta, meta.key === "permission" && !meta.base ? "此教练在此场尚无授权记录；提交后才会生效。" : "已载入所选对象的最新资料。");
        return;
      }
      meta.version++; meta.changed.add(name);
      if (meta.key === "legacy") { dryRun = null; byId("adminImportConfirm").checked = false; }
      updateButtons(meta);
    });
    scope.listen(form.querySelector("[data-retry]"), "click", () => void run(meta, { retry: true }));
    scope.listen(form.querySelector("[data-rebase]"), "click", () => {
      if (!current() || meta.pending || meta.needsRefresh || meta.receipt?.committed === "unknown") return;
      load(meta, meta.changed); meta.receipt = null; meta.syncPending = false; updateButtons(meta);
      feedback(meta, "已采用最新未编辑字段并保留您的已改字段。请核对后明确重新提交。");
    });
  }
  editors = installAdminEditors({ root, scope, readProjection: projection, onImportReadState(pending) {
    const meta = forms.get("legacy");
    meta.filePending = pending;
    if (pending) { meta.version++; meta.changed.add("source"); dryRun = null; byId("adminImportConfirm").checked = false; }
    updateButtons(meta);
  } });
  writeControl(forms.get("sessions").form, "sessions", "[]");
  writeControl(forms.get("sessionBatch").form, "sessionsBatch", "[]");
  for (const name of ["coachMapping", "studentMapping"]) writeControl(forms.get("legacy").form, name, "{}");
  scope.listen(byId("adminRefresh"), "click", () => void refresh());
  scope.listen(byId("adminImportConfirm"), "change", updateImportButton);
  scope.listen(byId("adminApplyImport"), "click", () => void run(forms.get("legacy"), { apply: true }));
  scope.listen(byId("adminSessionPreview"), "click", () => {
    if (!current()) return;
    const node = byId("adminSessionPreviewResult");
    try { const command = commandForForm("sessionBatch", forms.get("sessionBatch").form, projection()); renderAdminView(node, JSON.stringify({ count: command.payload.sessions.length, sessions: command.payload.sessions }, null, 2)); }
    catch (error) { renderAdminView(node, error.message); }
  });
  scope.listen(byId("adminReload"), "click", () => { if (active) port.reload?.(); });
  for (const [id, key] of [["adminUserFilter", "users"], ["adminRecordFilter", "records"]]) scope.listen(byId(id), "input", event => { if (current()) { filters[key] = event.target.value; renderProductFacts(root, projection(), filters); } });
  scope.listen(root, "click", event => {
    const button = event.target.closest("[data-edit-resource]");
    if (!button || !current()) return;
    const meta = forms.get(button.dataset.editResource);
    if (meta.changed.size || meta.pending || meta.receipt?.committed === "unknown" || meta.syncPending) { feedback(meta, "当前表单有草稿或在途操作，请先保存、确认或明确放弃草稿。", true, true); return; }
    writeControl(meta.form, targetFields[meta.key], button.dataset.resourceId); meta.receipt = null; meta.version++; load(meta); meta.form.querySelector("input:not([readonly]),select").focus();
  });
  byId("adminProduct").hidden = false;
  byId("adminLocalNotice").hidden = true;
  byId("resetDemo").hidden = true; byId("resetDemo").disabled = true;
  if (current()) { showFacts({ initial: true }); notice("已载入管理员资料。保存结果会在各表单下方显示。"); }
  return Object.freeze({ refresh, destroy() { if (!active) return; active = false; scope.destroy(); releaseAdminViews(root);
    for (const node of root.querySelectorAll('select, [data-editor], #adminUserList, #adminPermissionList, #adminRinkList, #adminSessionList, #adminRecordList')) unmountFrom(node);
  } });
}
