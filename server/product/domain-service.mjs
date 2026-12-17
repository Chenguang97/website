import { saveStudentProfile } from "./student-profile.mjs";
import { queryAvailability } from "./availability-query.mjs";
import { setRinkPermission } from "./rink-permissions.mjs";
import { randomUUID } from "node:crypto";
import { datesInRange } from "../../js/domain/calendar-date.mjs";
import { BusinessError, boundedDates, copy, fail, keys, object, productTime, signature, text, workspace } from "./business-values.mjs";
import { capabilities, createProjections } from "./projections.mjs";
import { servesAsCoach, userDto } from "./user-identity.mjs";
import { configFor, previewSchedule } from "./schedule-authority.mjs";
import { bookingCommand } from "./booking-commands.mjs";
import { coachCommand, ownCoach } from "./coach-commands.mjs";
import { requestCommand } from "./request-commands.mjs";
import { legacyImport } from "./legacy-import.mjs";
import { managementCommand, waitlistCommand } from "./management-commands.mjs";
const bookingTypes = ["book", "cancel-booking", "modify-booking", "undo-booking"];
const coachTypes = ["save-profile", "admin-save-coach-profile", "publish-availability", "create-unavailable", "delete-unavailable"];
const requestTypes = ["create-request", "message-request", "propose-request", "accept-request", "end-request", "extend-request"];
const managementTypes = ["admin-update-user", "admin-update-rink", "admin-import-sessions", "admin-set-rink-permission"];
const commandTypes = [...bookingTypes, ...coachTypes, ...requestTypes, ...managementTypes, "waitlist-subscribe", "waitlist-unsubscribe", "legacy-import", "save-student-profile"];
const exactReceiptReplays = 3;
function createDomainService({ store, timeZone = "America/Phoenix", idFactory = randomUUID }) {
  const time = productTime(timeZone), projections = createProjections({ time });
  function actorFor(user, required = true) {
    if (!user) {
      if (required) fail("unauthenticated", "请先登录。", 401);
      return null;
    }
    const latest = store.findUserById(user.id);
    if (!latest || latest.status === "suspended" || !["student", "coach", "admin"].includes(latest.role)) fail("unauthenticated", "身份已失效，请重新登录。", 401);
    if (latest.status !== "active" && !(latest.role === "coach" && latest.status === "pending")) fail("forbidden", "账户尚未启用。", 403);
    return latest;
  }
  function bootstrap(user, now = /* @__PURE__ */ new Date()) {
    const actor = actorFor(user, false), { revision, data } = store.readWorkspace();
    return { service: true, user: userDto(actor), revision, data: projections.project(data, actor, store.listUsers(), now), capabilities: capabilities(timeZone) };
  }
  function availability(user, input, now = /* @__PURE__ */ new Date()) {
    const actor = actorFor(user), snapshot = store.readWorkspace(), data = workspace(snapshot.data);
    const activeCoaches = new Set(store.listUsers().filter((user2) => servesAsCoach(user2)).map((user2) => user2.coachId));
    data.slots = data.slots.filter((row) => row.booked || activeCoaches.has(row.coachId));
    data.scheduling.templates = data.scheduling.templates.filter(row => activeCoaches.has(row.coachId));
    return { ok: true, revision: snapshot.revision, slots: queryAvailability({ data, actor, input, now, time, users: store.listUsers() }) };
  }
  function publicCoach(coachId) {
    const approved = store.listUsers().some((user) => servesAsCoach(user, coachId));
    const data = store.readWorkspace().data;
    const profile = approved && Object.hasOwn(data.coachProfiles, coachId) ? projections.publicProfile(data.coachProfiles[coachId], coachId, data) : null;
    if (!profile) fail("not-found", "公开教练资料不存在。", 404);
    return { service: true, profile };
  }
  function preview(user, input, now = /* @__PURE__ */ new Date()) {
    keys(input, ["coachId", "config", "dates", "start", "end", "expectedRevision"]);
    const actor = actorFor(user), snapshot = store.readWorkspace(), data = workspace(snapshot.data);
    const coachId = ownCoach({ actor }, input.coachId);
    if (input.expectedRevision !== void 0 && input.expectedRevision !== snapshot.revision) fail("revision-conflict", "服务器资料已变化，请刷新后重新预览。", 409);
    let dates = input.dates;
    if (dates === void 0) dates = boundedDates(input.start, input.end, 62);
    if (!Array.isArray(dates) || !dates.length || dates.length > 62) fail("invalid-range", "预览须为1到62个有效日期。");
    dates = [...new Set(dates)];
    for (const date of dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !datesInRange(date, date).length || date < time.wall(now).date) fail("invalid-range", "预览日期无效或已过去。");
    const result = previewSchedule(data, coachId, configFor(data, coachId, input.config), dates, now, time);
    return { ok: true, revision: snapshot.revision, ...result };
  }
  function execute(user, command, now = /* @__PURE__ */ new Date()) {
    keys(command, ["id", "expectedRevision", "type", "payload"]);
    const key = text(command.id, "命令ID", 160);
    if (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) fail("revision-required", "命令必须携带有效 expectedRevision。", 400);
    if (!commandTypes.includes(command.type)) fail("command-unknown", "不支持此业务命令。", 400);
    object(command.payload);
    return store.transaction(() => {
      const actor = actorFor(user);
      if (actor.status !== "active" && command.type !== "save-profile") fail("coach-pending", "申请尚未批准，当前仅可完善本人资料。", 403);
      const fingerprint = signature({ command, authority: { role: actor.role, coachId: actor.coachId } });
      const receipt = store.getReceipt(actor.id, key);
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) fail("idempotency-conflict", "此命令ID已用于不同内容或权限上下文。", 409);
        // Recent receipts replay the exact committed response. Older compacted
        // receipts keep only the outcome and replay with the current projection.
        if (Object.hasOwn(receipt.response, "data")) return copy(receipt.response);
        const outcome = receipt.response;
        const current = store.readWorkspace();
        return copy({ ...outcome, ...(current.revision !== outcome.revision ? { revision: current.revision, committedRevision: outcome.revision } : {}), data: projections.project(current.data, actor, store.listUsers(), now) });
      }
      const snapshot = store.readWorkspace();
      if (snapshot.revision !== command.expectedRevision) fail("revision-conflict", "服务器资料已更新，草稿未被覆盖，请同步后重试。", 409, { revision: snapshot.revision });
      const ctx = { store, actor, data: workspace(snapshot.data), now: new Date(now), time, idFactory };
      let result;
      if (command.type === "save-student-profile") result = saveStudentProfile(ctx, command.payload);
      else if (bookingTypes.includes(command.type)) result = bookingCommand(ctx, command.type, command.payload);
      else if (coachTypes.includes(command.type)) result = coachCommand(ctx, command.type, command.payload);
      else if (requestTypes.includes(command.type)) result = requestCommand(ctx, command.type, command.payload);
      else if (command.type === "admin-set-rink-permission") {
        keys(command.payload, ["coachId", "rinkId", "status"]);
        result = setRinkPermission(ctx, command.payload);
      } else if (managementTypes.includes(command.type)) result = managementCommand(ctx, command.type, command.payload);
      else if (command.type.startsWith("waitlist-")) result = waitlistCommand(ctx, command.type, command.payload);
      else result = legacyImport(ctx, command.payload);
      const dryRun = command.type === "legacy-import" && result.dryRun;
      const written = dryRun ? snapshot : store.writeWorkspace({ expectedRevision: snapshot.revision, data: ctx.data });
      const revision = written.revision;
      // A permission change may invalidate the initiating actor's session. A self
      // downgrade is prohibited; projections always use the fresh server actor.
      const fresh = store.findUserById(actor.id);
      const response = { ok: true, revision, result, data: projections.project(written.data, fresh, store.listUsers(), now) };
      store.putReceipt({ actorId: actor.id, key, fingerprint, response });
      // A full projection per receipt grew the database with commands x workspace
      // size; only each actor's latest receipts keep it for exact retry replay.
      store.compactReceipts?.(actor.id, exactReceiptReplays);
      store.appendAudit({ actorId: actor.id, action: command.type, details: { commandId: key, revision, dryRun, ...ctx.auditDetails }, at: now.toISOString() });
      return copy(response);
    });
  }
  return Object.freeze({ bootstrap, publicCoach, availability, preview, execute });
}
export {
  BusinessError,
  createDomainService
};
