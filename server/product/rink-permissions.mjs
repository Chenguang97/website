import { fail } from "./business-values.mjs";
function allowedRinkNames(data, coachId) {
  const ids = new Set((data.rinkPermissions || []).filter((row) => row.coachId === coachId && row.status === "approved").map((row) => row.rinkId));
  return data.rinks.filter((rink) => ids.has(rink.id) && rink.active !== false).map((rink) => rink.name);
}
function authorizeLocation(data, coachId, location) {
  const allowed = allowedRinkNames(data, coachId);
  if (location === "Zoom") return;
  if (location === "Any served rink" && data.coachProfiles[coachId]?.servedRinks?.some((name) => allowed.includes(name))) return;
  if (!allowed.includes(location)) fail("rink-permission", "该教练尚未获得此冰场的有效人工授权。", 403);
}
function setRinkPermission(ctx, payload) {
  if (ctx.actor.role !== "admin") fail("forbidden", "仅管理员可批准冰场权限。", 403);
  const { coachId, rinkId, status } = payload;
  if (!["approved", "suspended", "removed"].includes(status)) fail("invalid", "冰场权限状态无效。");
  if (!ctx.store.listUsers().some((user) => user.coachId === coachId && ["coach", "student"].includes(user.role)) || !ctx.data.rinks.some((row2) => row2.id === rinkId)) fail("not-found", "教练或冰场不存在。", 404);
  const previous = ctx.data.rinkPermissions.find((row2) => row2.coachId === coachId && row2.rinkId === rinkId);
  const row = { ...previous, id: previous?.id || ctx.idFactory(), coachId, rinkId, status, updatedAt: ctx.now.toISOString(), updatedBy: ctx.actor.id };
  ctx.data.rinkPermissions = [...ctx.data.rinkPermissions.filter((item) => item.coachId !== coachId || item.rinkId !== rinkId), row];
  return { permissionId: row.id, coachId, rinkId, status, existingBookingsPreserved: true };
}
export {
  allowedRinkNames,
  authorizeLocation,
  setRinkPermission
};
