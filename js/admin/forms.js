import { applyEditorValue, parseImport } from "./editors.js";
const clone = value => JSON.parse(JSON.stringify(value));
export const targetFields = { user: "userId", permission: "coachId", profile: "coachId", rink: "id", sessions: "sessionId" };
const profileArrays = ["lessonOptions", "teachingDisciplines", "specialties", "customSpecialties", "selectedCustomSpecialties"];
const profileStrings = ["name", "subject", "city", "bio", "photoUrl", "homeRink", "travelConditions"];
export function readControl(form, name) {
  const field = form.elements.namedItem(name);
  return field?.type === "checkbox" ? field.checked : field?.value ?? "";
}
export function writeControl(form, name, value) {
  const field = form.elements.namedItem(name);
  if (!field) return;
  if (field.type === "checkbox") field.checked = Boolean(value);
  else field.value = value ?? "";
  applyEditorValue(form, name, value);
}
export function jsonInput(form, name, array = false) {
  let value;
  try { value = JSON.parse(readControl(form, name)); }
  catch { throw new Error(`${(form.elements.namedItem(name).closest("label")?.firstChild.textContent.trim() || "资料")}：JSON 语法无效。`); }
  if (!value || typeof value !== "object" || Array.isArray(value) !== array) throw new Error(`${name} 必须是 JSON ${array ? "数组" : "对象"}。`);
  return value;
}
export function formResource(key, form, projection) {
  const data = projection.data;
  const target = readControl(form, targetFields[key]);
  if (key === "user") return data.users?.find(user => user.id === target) ?? null;
  if (key === "profile") return data.coachProfiles?.[target] ?? null;
  if (key === "rink") return data.rinks?.find(rink => rink.id === target) ?? null;
  if (key === "permission") return data.rinkPermissions?.find(row => row.coachId === target && row.rinkId === readControl(form, "rinkId")) ?? null;
  if (key === "sessions") return data.freestyleSessions?.find(row => row.id === target) ?? null;
  if (key === "sessionBatch") return { sessions: data.freestyleSessions, rinks: data.rinks };
  return { revision: projection.revision };
}
export function resourceFields(key, resource, form, data) {
  const source = resource || {};
  if (key === "user") return { name: source.name || "", role: source.role || "student", status: source.status || "active" };
  if (key === "permission") return { status: source.status || "approved" };
  if (key === "rink") return { name: source.name || "", address: source.address || "", active: source.active !== false, closures: JSON.stringify(source.closures || [], null, 2) };
  if (key === "profile") {
    const account = data.users?.find(user => user.coachId === readControl(form, "coachId"));
    return { ...Object.fromEntries(profileStrings.map(name => [name, source[name] || (name === "name" ? account?.name || "" : "")])),
      ...Object.fromEntries(profileArrays.map(name => [name, name === "lessonOptions" ? JSON.stringify(source[name] || []) : (source[name] || []).join("\n")])),
      rate: source.rate ?? "", basePriceUnitMinutes: source.basePriceUnitMinutes ?? 30,
      servedRinks: (source.servedRinks || []).join("\n"), travelsToOtherRinks: source.travelsToOtherRinks || false,
      skatingStartYear: source.skatingStartYear ?? "", coachingStartYear: source.coachingStartYear ?? "",
      cancellationLeadMinutes: source.cancellationLeadMinutes ?? "" };
  }
  if (key === "sessions") return { sessions: JSON.stringify(resource ? [resource] : []) };
  return {};
}
export function loadResource(key, form, projection, preserve = new Set()) {
  const resource = formResource(key, form, projection);
  for (const [name, value] of Object.entries(resourceFields(key, resource, form, projection.data))) {
    if (!preserve.has(name)) writeControl(form, name, value);
  }
  return resource === null ? null : clone(resource);
}
export function commandForForm(key, form, projection, { apply = false } = {}) {
  if (key === "user") return { type: "admin-update-user", payload: { userId: readControl(form, "userId"), changes: { name: readControl(form, "name"), role: readControl(form, "role"), status: readControl(form, "status") } } };
  if (key === "permission") return { type: "admin-set-rink-permission", payload: { coachId: readControl(form, "coachId"), rinkId: readControl(form, "rinkId"), status: readControl(form, "status") } };
  if (key === "rink") {
    const rink = { name: readControl(form, "name"), address: readControl(form, "address"), active: readControl(form, "active"), closures: jsonInput(form, "closures", true) };
    if (readControl(form, "id")) rink.id = readControl(form, "id");
    return { type: "admin-update-rink", payload: { rink } };
  }
  if (key === "sessions") return { type: "admin-import-sessions", payload: { sessions: jsonInput(form, "sessions", true) } };
  if (key === "sessionBatch") return { type: "admin-import-sessions", payload: { sessions: jsonInput(form, "sessionsBatch", true) } };
  if (key === "legacy") {
    // B owns legacy array/v2 parsing and shared codec compatibility. Keep pasted source intact.
    const { source } = parseImport(readControl(form, "source"));
    return { type: "legacy-import", payload: { source, coachMapping: jsonInput(form, "coachMapping"), studentMapping: jsonInput(form, "studentMapping"), dryRun: !apply } };
  }
  if (key === "profile") {
    const coachId = readControl(form, "coachId");
    const profile = clone(projection.data.coachProfiles?.[coachId] || {});
    for (const name of profileStrings) profile[name] = readControl(form, name);
    for (const name of profileArrays) profile[name] = name === "lessonOptions" ? jsonInput(form, name, true) : readControl(form, name).split("\n").map(value => value.trim()).filter(Boolean);
    if (!profile.lessonOptions.length) throw new Error("请至少添加一项课程并填写价格。");
    profile.servedRinks = readControl(form, "servedRinks").split("\n").map(value => value.trim()).filter(Boolean);
    profile.rate = Number(readControl(form, "rate"));
    profile.basePriceUnitMinutes = Number(readControl(form, "basePriceUnitMinutes"));
    profile.travelsToOtherRinks = readControl(form, "travelsToOtherRinks");
    for (const name of ["skatingStartYear", "coachingStartYear"]) profile[name] = readControl(form, name) === "" ? null : Number(readControl(form, name));
    if (readControl(form, "cancellationLeadMinutes") !== "") profile.cancellationLeadMinutes = Number(readControl(form, "cancellationLeadMinutes"));
    return { type: "admin-save-coach-profile", payload: { coachId, profile } };
  }
  throw new Error("未知管理表单。");
}
export function replaceOptions(select, options, { empty = false, emptyLabel = "新建冰场" } = {}) {
  const doc = select.ownerDocument, selected = select.value;
  const nodes = options.map(([value, label]) => { const option = doc.createElement("option"); option.value = value; option.textContent = label; return option; });
  if (empty) { const option = doc.createElement("option"); option.value = ""; option.textContent = emptyLabel; nodes.unshift(option); }
  if (selected && !nodes.some(option => option.value === selected)) { const missing = doc.createElement("option"); missing.value = selected; missing.textContent = "原选择已不可用，请重新选择"; nodes.push(missing); }
  if (select.options.length === nodes.length && nodes.every((node, index) => select.options[index].value === node.value && select.options[index].textContent === node.textContent)) return;
  select.replaceChildren(...nodes);
  if (selected) select.value = selected;
}
