import { productClient } from "./runtime.js";
// The server re-validates these commands against its latest facts, so a
// revision moved by someone else's unrelated write is rebased once instead of
// failing. Draft-carrying commands (profile, availability, admin) stay strict.
const rebaseOnRevisionConflict = new Set(["book", "cancel-booking", "modify-booking", "create-request", "message-request", "propose-request", "accept-request", "end-request", "extend-request", "waitlist-subscribe", "waitlist-unsubscribe"]);
const failed = (code, message, extra = {}) => Object.freeze({ ok: false, committed: false, status: 0, code, message, retryable: false, ...extra });

// Lazy owner dependency is essential: importing this transport-facing module must
// not instantiate local/demo state before the role bootstrap gate completes.
export function createServiceOperations({ client = productClient, loadOwner = () => import("../core/state.js") } = {}) {
  let ownerPort = null, initializing = null;
  async function initializeServiceOperations() {
    if (client.readContext().mode !== "service" || !client.readBootstrap()) return failed("source", "请先完成服务 bootstrap。");
    if (ownerPort) return { ok: true };
    if (!initializing) initializing = loadOwner().then(owner => {
      const view = owner.readServiceOwnerState();
      if (!view.service || view.identityCurrent === false || view.actorId !== (client.readSession()?.user?.id || null)) return failed("actor", "账号已变化，请重新载入。");
      ownerPort = owner; return { ok: true };
    }).finally(() => { initializing = null; });
    return initializing;
  }
  async function apply(receipt, operation, owner) {
    if (!receipt.ok) {
      const uncertain = receipt.status >= 500 || ["network", "timeout", "aborted", "protocol", "superseded"].includes(receipt.code);
      return Object.freeze({ ...receipt, operation, committed: uncertain ? "unknown" : false, retryable: receipt.retryable || uncertain });
    }
    const latest = client.readBootstrap();
    if (!latest) return Object.freeze({ ...receipt, operation, committed: true, applied: false, ownerResult: failed("projection", "缺少已确认的服务投影。") });
    const packet = { actorId: operation.actorId, revision: latest.revision, sequence: latest.sequence, data: latest.data };
    const result = operation.submission
      ? owner[operation.resource === "profile" ? "confirmServiceProfilePublication" : "confirmServiceAvailabilityPublication"](operation.submission,
        { ...packet, ok: true, commandId: operation.command.id, ackRevision: receipt.data.revision })
      : owner.receiveServiceProjection(packet);
    return Object.freeze({ ...receipt, operation, committed: true, applied: result.ok, ownerResult: result });
  }
  function profilePayload(profile, coachId = profile?.coachId || profile?.id) {
    if (!profile || typeof profile !== "object" || typeof coachId !== "string" || !coachId) return null;
    // These are client projection/owner identity metadata, not editable fields.
    // Server merges existing unknown saved fields; never invent privileged fields.
    return { coachId, profile: Object.fromEntries(Object.entries(profile).filter(([key]) => !["coachId", "id", "unavailable"].includes(key))) };
  }
  const operations = {
    initializeServiceOperations,
    async refreshServiceState() {
      if (client.readContext().mode !== "service") return failed("source", "请先连接账号服务。");
      const receipt = await client.getBootstrap();
      if (!receipt.ok) return receipt;
      const initialized = await initializeServiceOperations();
      if (!initialized.ok) return initialized;
      const owner = ownerPort;
      const latest = client.readBootstrap();
      const result = owner.receiveServiceProjection({ actorId: client.readSession()?.user?.id || null, revision: latest.revision, sequence: latest.sequence, data: latest.data });
      return Object.freeze({ ...receipt, applied: result.ok, ownerResult: result });
    },
    async executeServiceCommand(type, payload, options = {}) {
      // No await before payload freezing and submission capture: one synchronous boundary.
      const owner = ownerPort;
      if (!owner) return failed("owner-not-ready", "页面尚未完成服务初始化，请重试。");
      const view = owner.readServiceOwnerState(), actorId = client.readSession()?.user?.id || null;
      if (!view.service || view.identityCurrent === false || view.actorId !== actorId) return failed("actor", "账号已变化，请重新载入页面。");
      if (client.readSession()?.user?.status === "pending" && type !== "save-profile") return failed("coach-pending", "申请待审核，目前仅可完善本人资料。");
      let candidate = payload, acceptedSafety = options?.acceptedSafety;
      if (type === "publish-availability" && acceptedSafety !== undefined) {
        const compiled = owner.compileServiceAvailabilityPublication({ coachId: payload.coachId || client.readSession()?.user?.coachId, candidate: payload, acceptedSafety });
        if (!compiled.ok) return failed(compiled.reason, compiled.message || "无法确认安全关闭来源。");
        candidate = compiled.candidate; acceptedSafety = compiled.acceptedSafety;
      }
      let command;
      try { command = client.createCommand(type, candidate, { expectedRevision: view.revision }); } catch { return failed("command", "命令数据或版本不完整。"); }
      const resource = ["save-profile", "admin-save-coach-profile"].includes(type) ? "profile" : type === "publish-availability" ? "availability" : null;
      let submission = null;
      if (resource) {
        const capture = owner[resource === "profile" ? "captureServiceProfilePublication" : "captureServiceAvailabilityPublication"]({ coachId: payload.coachId || payload.profile?.coachId || client.readSession()?.user?.coachId, commandId: command.id, candidate: command.payload, ...(resource === "availability" && acceptedSafety !== undefined ? { acceptedSafety } : {}) });
        if (!capture.ok) return failed(capture.reason, capture.message || "无法登记本次发布。");
        submission = capture.submission;
      }
      let operation = Object.freeze({ actorId, command, resource, submission });
      let receipt = await client.executeCommand(command);
      if (!receipt.ok && receipt.status === 409 && receipt.code === "revision-conflict" && !resource && rebaseOnRevisionConflict.has(type)) {
        const refreshed = await operations.refreshServiceState();
        const latest = client.readBootstrap();
        if (refreshed.ok && latest && latest.revision > command.expectedRevision && (client.readSession()?.user?.id || null) === actorId) {
          let rebased;
          try { rebased = client.createCommand(type, candidate, { expectedRevision: latest.revision }); } catch { rebased = null; }
          if (rebased) { operation = Object.freeze({ actorId, command: rebased, resource, submission }); receipt = await client.executeCommand(rebased); }
        }
      }
      return apply(receipt, operation, owner);
    },
    async retryServiceOperation(receipt) {
      const operation = receipt?.operation, owner = ownerPort;
      if (!operation || !owner) return failed("operation", "没有可重试的服务操作。", { committed: receipt?.committed === "unknown" ? "unknown" : false });
      if (operation.actorId !== (client.readSession()?.user?.id || null) || owner.readServiceOwnerState().actorId !== operation.actorId || owner.readServiceOwnerState().identityCurrent === false) return failed("actor", "账号已变化，不能重试之前账号的操作。", { committed: receipt.committed === "unknown" ? "unknown" : false });
      const result = await apply(await client.executeCommand(operation.command), operation, owner);
      // Refusal of a later retry cannot prove an earlier ambiguous request never
      // committed (e.g. its session was revoked after that commit).
      return !result.ok && receipt.committed === "unknown" ? Object.freeze({ ...result, committed: "unknown" }) : result;
    },
    saveCoachProfile(profile) {
      const payload = profilePayload(profile);
      return payload ? operations.executeServiceCommand("save-profile", payload) : Promise.resolve(failed("profile", "资料所属教练不完整。"));
    },
    saveAdminCoachProfile(input) {
      const payload = profilePayload(input?.profile, input?.coachId);
      return payload ? operations.executeServiceCommand("admin-save-coach-profile", payload) : Promise.resolve(failed("profile", "请指定真实教练资料。"));
    },
    publishCoachAvailability: (payload, options) => operations.executeServiceCommand("publish-availability", payload, options),
  };
  return Object.freeze(operations);
}
export const { initializeServiceOperations, refreshServiceState, executeServiceCommand, retryServiceOperation, saveCoachProfile, saveAdminCoachProfile, publishCoachAvailability } = createServiceOperations();
