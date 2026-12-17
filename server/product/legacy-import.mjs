import { servesAsCoach } from "./user-identity.mjs";
import { decodeSchedule } from "../../js/domain/schedule-codec.mjs";
import { active, copy, fail, keys, object, overlaps, range, signature, text } from "./business-values.mjs";
// Keep unknown envelope fields quarantined with the import receipt. They never
// become auth records, workspace replacement fields or trusted rink grants.
function importSource(value) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      fail("import-format", "旧数据不是有效JSON。");
    }
  }
  const encoded = Array.isArray(source) || source?.version !== void 0;
  if (encoded) {
    if (!Array.isArray(source) && source?.version !== 2) fail("import-format", "不支持的旧排期版本。");
    const decoded = decodeSchedule(JSON.stringify(source));
    if (!decoded.readable || decoded.slots.length !== (Array.isArray(source) ? source.length : source.slots?.length)) fail("import-format", "旧排期包含不可读取的时段行。");
    source = { ...decoded.envelope || {}, slots: decoded.slots };
    delete source.version;
  }
  object(source, "旧数据");
  if (!Array.isArray(source.slots) && source.slots !== void 0) fail("import-format", "旧时段必须是数组。");
  return source;
}
function legacyImport(ctx, payload) {
  if (ctx.actor.role !== "admin") fail("forbidden", "需要管理员权限。", 403);
  keys(payload, ["dryRun", "source", "coachMapping", "studentMapping"]);
  const source = importSource(copy(payload.source)), coachMapping = payload.coachMapping || {}, studentMapping = payload.studentMapping || {};
  object(coachMapping);
  object(studentMapping);
  const users = ctx.store.listUsers(), issues = [];
  const mapCoach = (id) => {
    const target = Object.hasOwn(coachMapping, id) ? coachMapping[id] : null;
    if (!target || ["__proto__", "constructor", "prototype"].includes(target) || !users.some((user) => servesAsCoach(user, target))) {
      issues.push({ code: "coach-mapping", legacyId: id });
      return null;
    }
    return target;
  };
  const studentFor = (id) => {
    if (!Object.hasOwn(studentMapping, id)) return null;
    const target = studentMapping[id];
    if (!users.some((user) => user.id === target && user.role === "student" && user.status === "active")) {
      issues.push({ code: "student-mapping", legacyId: id });
      return null;
    }
    return target;
  };
  const rows = (key) => {
    if (source[key] !== void 0 && !Array.isArray(source[key])) fail("invalid", `${key} 必须是数组。`);
    const seen = new Set(ctx.data[key].map((row) => row.id));
    return (source[key] || []).map((input) => {
      object(input);
      text(input.id, "导入ID", 180);
      if (seen.has(input.id)) issues.push({ code: "id-conflict", kind: key, id: input.id });
      seen.add(input.id);
      let row = copy(input);
      if (["slots", "blockedExceptions", "bookingRequests"].includes(key)) row.coachId = mapCoach(input.coachId);
      if (key === "slots" || key === "blockedExceptions" || key === "freestyleSessions") range(row);
      if (key === "slots") {
        row.availabilityLocation ??= row.location;
        if (row.booked) {
          row.studentUserId = studentFor(row.id);
          row.ownershipStatus = row.studentUserId ? "mapped" : "unclaimed";
        }
      }
      if (key === "bookingRequests") {
        range(row.proposal);
        row.studentUserId = studentFor(row.id);
        row.ownershipStatus = row.studentUserId ? "mapped" : "unclaimed";
      }
      return row;
    });
  };
  const imported = Object.fromEntries(["slots", "blockedExceptions", "bookingRequests", "rinks", "freestyleSessions"].map((key) => [key, rows(key)]));
  const profileTargets = /* @__PURE__ */ new Set();
  const profiles = Object.fromEntries(Object.entries(source.coachProfiles || {}).map(([id, profile]) => {
    const mapped = mapCoach(id);
    if (profileTargets.has(mapped)) issues.push({ code: "profile-mapping-collision", coachId: mapped });
    profileTargets.add(mapped);
    if (mapped && Object.hasOwn(ctx.data.coachProfiles, mapped)) issues.push({ code: "profile-exists", coachId: mapped });
    return [mapped, copy(profile)];
  }));
  const planning = source.scheduling || {};
  const nextPlanning = copy(ctx.data.scheduling);
  for (const [key, value] of Object.entries(planning)) {
    if (["configs", "generatedConfigFingerprints"].includes(key)) for (const [id, row] of Object.entries(value)) {
      const mapped = mapCoach(id);
      if (mapped && Object.hasOwn(nextPlanning[key], mapped)) issues.push({ code: "planning-exists", coachId: mapped, kind: key });
      else nextPlanning[key][mapped] = copy(row);
    }
    else if (Array.isArray(value)) {
      const ids = new Set((Array.isArray(nextPlanning[key]) ? nextPlanning[key] : []).map((row) => row.id));
      const mapped = value.map((row) => {
        if (row.id && ids.has(row.id)) issues.push({ code: "planning-id-conflict", kind: key, id: row.id });
        ids.add(row.id);
        return { ...row, ...row.coachId ? { coachId: mapCoach(row.coachId) } : {} };
      });
      Object.defineProperty(nextPlanning, key, {value:[...(Array.isArray(nextPlanning[key]) ? nextPlanning[key] : []), ...mapped], enumerable:true, writable:true, configurable:true});
    } else if (!Object.hasOwn(nextPlanning, key)) Object.defineProperty(nextPlanning, key, {value:copy(value), enumerable:true, writable:true, configurable:true});
    else if (JSON.stringify(nextPlanning[key]) !== JSON.stringify(value)) issues.push({ code: "planning-field-conflict", kind: key });
  }
  const allSlots = [...ctx.data.slots, ...imported.slots];
  for (const request of imported.bookingRequests.filter((row) => row.bookingId)) {
    const original = allSlots.find((row) => row.id === request.bookingId && active(row));
    if (!original || original.coachId !== request.coachId || request.studentUserId && request.studentUserId !== original.studentUserId) issues.push({ code: "request-ownership", id: request.id });
    else request.originalBookingSignature = signature(original);
  }
  for (const row of imported.slots.filter(active)) {
    if (allSlots.some((other) => other !== row && active(other) && overlaps(row, other) && (row.coachId === other.coachId || row.studentUserId && row.studentUserId === other.studentUserId))) issues.push({ code: "booking-conflict", id: row.id });
  }
  const report = { dryRun: payload.dryRun !== false, valid: issues.length === 0, issues, counts: Object.fromEntries(Object.entries(imported).map(([key, value]) => [key, value.length])), unclaimed: imported.slots.filter((row) => row.booked && !row.studentUserId).length };
  if (report.dryRun) return report;
  if (issues.length) fail("import-invalid", "导入映射或数据冲突，请先检查 dryRun。", 409, { issues });
  for (const [key, value] of Object.entries(imported)) ctx.data[key].push(...value);
  Object.assign(ctx.data.coachProfiles, profiles);
  ctx.data.scheduling = nextPlanning;
  const known = ["coachProfiles", "slots", "scheduling", "blockedExceptions", "bookingRequests", "rinks", "freestyleSessions"];
  const extras = Object.fromEntries(Object.entries(source).filter(([key]) => !known.includes(key)));
  ctx.data.legacyImports = [...ctx.data.legacyImports || [], { id: ctx.idFactory(), at: ctx.now.toISOString(), actorId: ctx.actor.id, coachMapping:copy(coachMapping),studentMapping:copy(studentMapping),profileIdentities:Object.entries(source.coachProfiles||{}).map(([coachId,profile])=>({sourceCoachId:coachId,sourceProfileId:profile.id||null,sourceProfileCoachId:profile.coachId||null,targetCoachId:coachMapping[coachId]})),envelopeExtras: extras }];
  return report;
}
export {
  legacyImport
};
