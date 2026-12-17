import { servesAsCoach } from "./user-identity.mjs";
import { freestyleEligibility } from "../../js/domain/freestyle-sessions.mjs";
import { active, copy, fail, keys, overlaps, range, text } from "./business-values.mjs";
function admin(ctx) {
  if (ctx.actor.role !== "admin") fail("forbidden", "需要管理员权限。", 403);
}
function managementCommand(ctx, type, payload) {
  admin(ctx);
  if (type === "admin-update-user") {
    keys(payload, ["userId", "changes"]);
    keys(payload.changes, ["name", "status", "role", "coachId"]);
    const original = ctx.store.findUserById(payload.userId);
    if (!original) fail("not-found", "用户不存在。", 404);
    const patch = copy(payload.changes);
    if (patch.name !== void 0) patch.name = text(patch.name, "姓名", 100);
    if (patch.status !== void 0 && !["active", "pending", "suspended"].includes(patch.status) || patch.role !== void 0 && !["student", "coach", "admin"].includes(patch.role)) fail("invalid", "权限或状态无效。");
    const next = { ...original, ...patch };
    if (next.role === "coach") {
      if (!next.coachId) next.coachId = ctx.idFactory();
      text(next.coachId, "教练ID", 100);
      if (["__proto__", "constructor", "prototype"].includes(next.coachId)) fail("invalid", "教练ID不合法。");
      if (original.coachId && next.coachId !== original.coachId) fail("ownership-protected", "不能重分配已有教练身份。", 409);
      if (ctx.store.listUsers().some((user) => user.id !== original.id && user.coachId === next.coachId)) fail("ownership-protected", "该教练身份已有所属账户。", 409);
    } else if (patch.coachId !== void 0 && patch.coachId !== original.coachId) fail("invalid", "非教练角色不能指定教练ID。");
    if (original.id === ctx.actor.id && (next.role !== "admin" || next.status !== "active")) fail("self-permission", "不能撤销当前管理员自身权限。", 409);
    if (original.role === "admin" && original.status === "active" && (next.role !== "admin" || next.status !== "active") && !ctx.store.listUsers().some((user) => user.id !== original.id && user.role === "admin" && user.status === "active")) fail("last-admin", "必须保留至少一个有效管理员。", 409);
    ctx.store.updateUser(original.id, { ...patch, ...next.role === "coach" ? { coachId: next.coachId } : {} });
    return { userId: original.id };
  }
  if (type === "admin-update-rink") {
    keys(payload, ["rink"]);
    keys(payload.rink, ["id", "name", "address", "active", "closures"]);
    const candidate = payload.rink, id = candidate.id === void 0 || candidate.id === "" ? ctx.idFactory() : text(candidate.id, "冰场ID", 180), name = text(candidate.name, "冰场名", 200);
    if (candidate.address !== void 0 && (typeof candidate.address !== "string" || candidate.address.length > 500)) fail("invalid", "冰场地址须为最多500字符的文字。");
    if (candidate.active !== void 0 && typeof candidate.active !== "boolean") fail("invalid", "冰场状态无效。");
    if (candidate.closures !== void 0 && !Array.isArray(candidate.closures)) fail("invalid", "停场列表无效。");
    for (const closure of candidate.closures || []) range(closure);
    const previous = ctx.data.rinks.find((row) => row.id === id);
    if (previous && previous.name !== name && ctx.data.slots.some((row) => active(row) && row.location === previous.name)) fail("booking-protected", "已有预约引用的冰场不能直接改名。", 409);
    if (ctx.data.rinks.some((row) => row.id !== id && row.name === name)) fail("duplicate", "冰场名已存在。", 409);
    const rink = { ...previous, ...copy(candidate), id, name };
    ctx.data.rinks = [...ctx.data.rinks.filter((row) => row.id !== id), rink];
    const affected = ctx.data.slots.filter((row) => active(row) && row.location === name && (rink.active === false || (rink.closures || []).some((closure) => overlaps(closure, row))));
    return { rinkId: id, existingBookingsPreserved: true, affectedBookingCount: affected.length };
  }
  keys(payload, ["sessions"]);
  if (!Array.isArray(payload.sessions) || payload.sessions.length > 1e4) fail("invalid", "场次列表无效。");
  const seen = /* @__PURE__ */ new Set();
  const rows = payload.sessions.map((input) => {
    keys(input, ["id", "rinkId", "date", "start", "end", "name", "title", "price", "capacity", "active"]);
    range(input);
    if (!ctx.data.rinks.some((row) => row.id === input.rinkId)) fail("rink-missing", "场次冰场不存在。");
    if (input.active !== undefined && typeof input.active !== "boolean") fail("invalid", "场次状态无效。");
    if (input.price !== void 0 && (!["number", "string"].includes(typeof input.price) || input.price === "" || !Number.isFinite(Number(input.price)) || Number(input.price) < 0)) fail("invalid", "场次价格无效。");
    for (const key of ["name", "title"]) if (input[key] !== void 0 && (typeof input[key] !== "string" || input[key].length > 200)) fail("invalid", "场次名称须为最多200字符的文字。");
    if (input.id !== void 0 && input.id !== "") text(input.id, "场次ID", 180);
    if (input.capacity !== void 0 && (!Number.isInteger(input.capacity) || input.capacity < 0)) fail("invalid", "场次容量无效。");
    const id = input.id || ctx.idFactory();
    if (seen.has(id)) fail("duplicate", "场次ID重复。");
    seen.add(id);
    return { ...ctx.data.freestyleSessions.find((row) => row.id === id), ...copy(input), id };
  });
  const supported = ctx.data.slots.filter(row => active(row) && row.location !== "Zoom" && freestyleEligibility(row, ctx.data.freestyleSessions, ctx.data.rinks).allowed);
  ctx.data.freestyleSessions = [...ctx.data.freestyleSessions.filter((row) => !seen.has(row.id)), ...rows];
  const affected = supported.filter(row => !freestyleEligibility(row, ctx.data.freestyleSessions, ctx.data.rinks).allowed);
  return { imported: rows.length, existingBookingsPreserved: true, affectedBookingCount: affected.length, affectedBookingIds: affected.map(row => row.id) };
}
function waitlistCommand(ctx, type, payload) {
  if (ctx.actor.role !== "student") fail("forbidden", "仅学生可管理自己的候补。", 403);
  if (type === "waitlist-unsubscribe") {
    keys(payload, ["id"]);
    const row2 = ctx.data.waitlist.find((row3) => row3.id === payload.id && row3.studentUserId === ctx.actor.id);
    if (!row2) fail("not-found", "候补记录不存在。", 404);
    ctx.data.waitlist = ctx.data.waitlist.filter((item) => item.id !== row2.id);
    return { id: row2.id, removed: true, externalNotification: false };
  }
  keys(payload, ["coachId", "date", "start", "end", "location"]);
  range(payload);
  if (payload.location !== void 0 && payload.location !== null) text(payload.location, "候补地点", 200);
  if (ctx.time.instant(payload.date, payload.start) <= ctx.now) fail("past", "候补时间必须在未来。");
  const coach = ctx.store.listUsers().find((user) => servesAsCoach(user, payload.coachId));
  if (!coach || !ctx.data.coachProfiles[payload.coachId]) fail("coach-unavailable", "教练不可用。");
  const existing = ctx.data.waitlist.find((row2) => row2.studentUserId === ctx.actor.id && row2.coachId === payload.coachId && row2.date === payload.date && row2.start === payload.start && row2.end === payload.end && row2.location === (payload.location || null));
  if (existing) return { id: existing.id, externalNotification: false };
  const row = { ...copy(payload), location: payload.location || null, id: ctx.idFactory(), studentUserId: ctx.actor.id, status: "waiting", createdAt: ctx.now.toISOString(), externalNotification: false };
  ctx.data.waitlist.push(row);
  return { id: row.id, externalNotification: false };
}
export {
  managementCommand,
  waitlistCommand
};
