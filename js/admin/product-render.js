const statusLabel = value => ({ active: "启用", pending: "待审核", suspended: "暂停", approved: "已批准", removed: "已移除", Booked: "已预约", Cancelled: "已取消", cancelled: "已取消" }[value] || value || "—");
const roleLabel = value => ({ admin: "管理员", coach: "教练", student: "学生" }[value] || "账户");
const canceled = row => /cancel/i.test(String(row.status || ""));
export function isManagementBooking(row) { return Boolean(row.booked) && !canceled(row); }
function table(host, headers, rows) {
  const doc = host.ownerDocument;
  const element = doc.createElement("table"), caption = doc.createElement("caption");
  caption.textContent = `共 ${rows.length} 条记录`; element.append(caption);
  const head = doc.createElement("thead"), titles = doc.createElement("tr");
  for (const title of headers) { const cell = doc.createElement("th"); cell.scope = "col"; cell.textContent = title; titles.append(cell); }
  head.append(titles); element.append(head);
  const body = doc.createElement("tbody");
  for (const values of rows) {
    const tr = doc.createElement("tr");
    for (const value of values) { const td = doc.createElement("td"); if (value?.nodeType) td.append(value); else td.textContent = String(value ?? "—"); tr.append(td); }
    body.append(tr);
  }
  element.append(body); host.replaceChildren(element);
}
export function renderProductFacts(root, projection, filters = {}) {
  const data = projection.data, users = data.users || [], rinks = data.rinks || [], slots = data.slots || [];
  const doc = root.ownerDocument;
  const byId = id => root.querySelector(`#${id}`);
  for (const [id, count] of Object.entries({ adminCoachCount: users.filter(user => user.role === "coach").length, adminBookedCount: slots.filter(isManagementBooking).length, adminRinkCount: rinks.length, availableCount: slots.filter(row => !row.booked && !canceled(row)).length, bookedCount: slots.filter(isManagementBooking).length })) byId(id).textContent = count;
  byId("adminRevision").textContent = `${users.length} 个账户 · 已刷新资料`;
  const matches = (values, term = "") => values.join(" ").toLocaleLowerCase().includes(term.toLocaleLowerCase());
  const editButton = (kind, id) => { const button = doc.createElement("button"); button.type = "button"; button.dataset.editResource = kind; button.dataset.resourceId = id; button.textContent = "编辑"; return button; };
  table(byId("adminUserList"), ["姓名", "邮箱", "角色", "账户状态", "操作"], users.filter(user => matches([user.id, user.coachId, user.name, user.email, user.role, user.status, roleLabel(user.role), statusLabel(user.status)], filters.users)).map(user => [user.name, user.email, roleLabel(user.role), statusLabel(user.status), editButton("user", user.id)]));
  const coachName = id => users.find(user => user.coachId === id)?.name || data.coachProfiles?.[id]?.name || "已存档教练";
  const rinkName = id => rinks.find(rink => rink.id === id)?.name || "已存档冰场";
  table(byId("adminPermissionList"), ["教练", "冰场", "独立授权", "更新日期"], (data.rinkPermissions || []).map(row => [coachName(row.coachId), rinkName(row.rinkId), statusLabel(row.status), row.updatedAt]));
  table(byId("adminRinkList"), ["名称", "地址", "状态", "停场安排", "操作"], rinks.map(row => [row.name, row.address, row.active === false ? "暂停" : "启用", (row.closures || []).map(item => `${item.date} ${item.start}–${item.end}`).join("；") || "无", editButton("rink", row.id)]));
  table(byId("adminSessionList"), ["冰场", "日期", "开始", "结束", "名称", "价格", "容量", "状态", "操作"], (data.freestyleSessions || []).map(row => [rinkName(row.rinkId), row.date, row.start, row.end, row.name || row.title, row.price, row.capacity, row.active === false ? "暂停" : "启用", editButton("sessions", row.id)]));
  const records = [...slots.filter(row => row.booked || canceled(row)).map(row => ({ ...row, kind: canceled(row) ? "取消记录" : "预约" })), ...(data.blockedExceptions || []).map(row => ({ ...row, kind: "不可预约" })), ...(data.scheduling?.blocks || []).map(row => ({ ...row, kind: `排程占用 ${row.kind || ""}` }))];
  table(byId("adminRecordList"), ["类型", "教练", "日期", "时间", "地点", "学生／归属", "状态", "课程价格／备注"], records.filter(row => matches([row.kind, coachName(row.coachId), row.date, row.student?.name, row.student?.email, row.status, row.note], filters.records)).map(row => [row.kind, coachName(row.coachId), row.date, `${row.start || ""}–${row.end || ""}`, row.location, row.student ? `${row.student.name || ""} ${row.student.email || ""} ${row.studentUserId ? "" : "未关联账户"}` : "", statusLabel(row.status), row.lessonPrice !== undefined ? `${row.lessonPrice} · ${row.note || ""}` : row.note || row.reason]));
}
