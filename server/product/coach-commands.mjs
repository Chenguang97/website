import { normalizeAvailabilityScope, withAvailabilityEditingScope } from '../../js/domain/availability-scope.mjs';
import { isAvailabilityClosure, validAvailabilityClosure, applyAvailabilityClosures, compileAvailabilityClosures } from '../../js/domain/availability-closures.mjs';
import { minuteOf, validRange } from "../../js/domain/calendar-primitives.mjs";
import { isValidCancellationLeadMinutes } from "../../js/domain/booking-policy.mjs";
import { profileFields } from "./profile-values.mjs";
import { isCalendarDate } from "../../js/domain/calendar-date.mjs";
import { authorizeLocation } from "./rink-permissions.mjs";
import { isValidBasePrice, isValidLessonPrice } from "../../js/domain/pricing.mjs";
import { schedulingConfigFingerprint } from "../../js/domain/scheduling-config.mjs";
import { active, copy, fail, keys, object, overlaps, range, signature, text } from "./business-values.mjs";
import { configFor, clipOpenAroundBookings, validatePublishedCandidate } from "./schedule-authority.mjs";
function ownCoach(ctx, requested, { pending = false } = {}) {
  if (ctx.actor.role !== "coach" || !ctx.actor.coachId || requested && requested !== ctx.actor.coachId) fail("forbidden", "仅本人教练身份可修改此资料或排程。", 403);
  if (!pending && ctx.actor.status !== "active") fail("coach-pending", "教练申请尚未批准，不能发布或管理开放时间。", 403);
  return ctx.actor.coachId;
}
// Compare the malformed stored value without numeric/JSON coercion: a new null,
// NaN, container shape or different legacy value cannot masquerade as unchanged.
function sameLegacyCancellationLead(left, right) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Object.prototype.toString.call(left) !== Object.prototype.toString.call(right)) return false;
  if (Array.isArray(left) && left.length !== right.length) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameLegacyCancellationLead(left[key], right[key]));
}
function saveProfile(ctx, payload, adminMode = false) {
  keys(payload, ["coachId", "profile"]);
  const coachId = adminMode ? text(payload.coachId, "教练ID", 150) : ownCoach(ctx, payload.coachId, { pending: true });
  if (adminMode && (ctx.actor.role !== "admin" || !ctx.store.listUsers().some((user) => user.role === "coach" && user.coachId === coachId))) fail("forbidden", "需要管理员身份及明确真实教练ID。", 403);
  object(payload.profile, "教练资料");
  for (const key of ["id", "coachId"]) if (payload.profile[key] !== void 0 && payload.profile[key] !== coachId) fail("profile-identity", "资料身份必须与当前owner一致。", 403);
  const previous = ctx.data.coachProfiles[coachId] || {};
  if (!adminMode && Object.hasOwn(payload.profile, 'name')) {
    const unchanged = Object.hasOwn(previous, 'name') && signature(previous.name) === signature(payload.profile.name);
    const initialIdentity = !Object.hasOwn(previous, 'name') && payload.profile.name === ctx.actor.name;
    if (!unchanged && !initialIdentity) fail('account-identity-readonly', '注册姓名不能通过账户资料修改。', 403);
  }
  for (const key of Object.keys(payload.profile || {})) if (![...profileFields, "id", "coachId"].includes(key) && (!Object.hasOwn(previous, key) || signature(previous[key]) !== signature(payload.profile[key]))) fail("invalid-field", `不支持修改字段 ${key}。`);
  const profile = { ...previous, ...copy(payload.profile) };
  if (!adminMode && !Object.hasOwn(profile, "name")) profile.name = ctx.actor.name;
  text(profile.name, "教练姓名", 100);
  if (!Array.isArray(profile.servedRinks) || !profile.servedRinks.length || profile.servedRinks.length > 50) fail("profile", "请至少选择一个可授课冰场。");
  for (const rink of profile.servedRinks) text(rink, "冰场", 200);
  if (!isValidBasePrice(profile.rate) || !Array.isArray(profile.lessonOptions) || !profile.lessonOptions.length || profile.lessonOptions.length > 100) fail("profile", "基础价格或课程列表无效。");
  const ids = /* @__PURE__ */ new Set();
  for (const lesson of profile.lessonOptions) {
    object(lesson,"课程");
    const previousLesson = previous.lessonOptions?.find((row) => row.id === lesson.id);
    for (const key of Object.keys(lesson)) if (!["id", "name", "duration", "price", "custom"].includes(key) && (!previousLesson || !Object.hasOwn(previousLesson, key) || signature(previousLesson[key]) !== signature(lesson[key]))) fail("invalid-field", `不支持修改课程字段 ${key}。`);
    text(lesson.id, "课程ID", 150);
    text(lesson.name, "课程名", 200);
    if (ids.has(lesson.id) || !Number.isInteger(Number(lesson.duration)) || Number(lesson.duration) <= 0 || Number(lesson.duration) > 1440 || lesson.price === null || typeof lesson.price === "boolean" || !isValidLessonPrice(lesson.price)) fail("profile", "课程时长、ID或价格无效。");
    ids.add(lesson.id);
    // Preserve unknown stored catalog fields through an ordinary field update.
    const prior = previous.lessonOptions?.find((row) => row.id === lesson.id);
    Object.assign(lesson, { ...prior, ...lesson, duration: Number(lesson.duration), price: Number(lesson.price) });
  }
  for (const prior of previous.lessonOptions || []) if (!ids.has(prior.id) && ctx.data.slots.some((row) => active(row) && row.coachId === coachId && row.lessonId === prior.id && ctx.time.instant(row.date, row.start) > ctx.now)) fail("lesson-booked", "有未来预约的课程不能删除。", 409);
  if (Object.hasOwn(payload.profile, "cancellationLeadMinutes") && !isValidCancellationLeadMinutes(payload.profile.cancellationLeadMinutes)) {
    const unchangedLegacy = Object.hasOwn(previous, "cancellationLeadMinutes")
      && sameLegacyCancellationLead(previous.cancellationLeadMinutes, payload.profile.cancellationLeadMinutes);
    if (!unchangedLegacy) fail("profile", "取消窗口须为不小于0的有效分钟数。");
  }
  for (const key of ["bio", "city", "subject", "travelConditions"]) if (profile[key] !== void 0 && (typeof profile[key] !== "string" || profile[key].length > 1e4)) fail("profile", `${key} 无效。`);
  if (profile.travelsToOtherRinks !== void 0 && typeof profile.travelsToOtherRinks !== "boolean") fail("profile", "跨场授课选项须为布尔值。");
  // Validate only fields this command changes so unchanged legacy values survive.
  const changed = (key) => Object.hasOwn(payload.profile, key) && (!Object.hasOwn(previous, key) || signature(previous[key]) !== signature(payload.profile[key]));
  for (const key of ["teachingDisciplines", "specialties", "customSpecialties", "selectedCustomSpecialties"]) {
    if (changed(key) && (!Array.isArray(profile[key]) || profile[key].length > 50 || profile[key].some((value) => typeof value !== "string" || value.length > 200))) fail("profile", `${key} 须为最多50项的文字列表。`);
  }
  for (const key of ["skatingStartYear", "coachingStartYear"]) {
    const value = profile[key];
    if (changed(key) && value !== null && value !== "" && !(["number", "string"].includes(typeof value) && Number.isInteger(Number(value)) && Number(value) >= 1900 && Number(value) <= ctx.now.getUTCFullYear() + 1)) fail("profile", `${key} 须为有效年份。`);
  }
  const assetPhoto = (value) => {
    try {
      const path = decodeURIComponent(value.split(/[?#]/)[0]);
      return /^(\/)?assets\/[a-zA-Z0-9_./-]+$/.test(path) && !path.split("/").includes("..") && !/[\x00-\x20\x7f]/.test(value);
    } catch {
      return false;
    }
  };
  if (profile.photoUrl !== void 0 && (typeof profile.photoUrl !== "string" || profile.photoUrl.length > 2e6 || !/^(https?:\/\/|data:image\/(png|jpeg|webp);base64,|$)/i.test(profile.photoUrl) && !assetPhoto(profile.photoUrl))) fail("profile", "照片地址无效。");
  profile.rate = Number(profile.rate);
  profile.basePriceUnitMinutes = 30;
  profile.homeRink = profile.servedRinks[0];
  ctx.data.coachProfiles[coachId] = profile;
  return { coachId };
}
// Preserve unknown supply annotations, not established appointment facts.
// Lesson snapshots may describe legacy supply; book always uses saved catalog.
const bookingFactFields = new Set([
  "id", "coachId", "date", "start", "end", "location", "availabilityLocation", "booked",
  "status", "student", "studentId", "studentUserId", "bookingId", "bookedAt", "bookedBy",
  "modifiedAt", "cancelledAt", "cancelledBy", "cancellation", "notifications", "version",
  "specialRequestId", "requestId", "consumedAvailabilitySlots", "history", "bookingHistory",
  "bookingUndo", "undoToken", "metadataSourceId",
]);
const supplyMetadata = source => Object.fromEntries(Object.entries(source).filter(([key]) => !bookingFactFields.has(key)));
function inheritedSupplyMetadata(input, source, coachId, future) {
  text(input.metadataSourceId, "供给元数据来源ID", 180);
  if (!source || !validRange(source.start, source.end) || source.coachId !== coachId || source.booked
    || typeof source.status === "string" && source.status.trim().toLowerCase() === "cancelled"
    || !future(source) || source.date !== input.date || source.location !== input.location
    || !(minuteOf(source.start) <= minuteOf(input.start) && minuteOf(source.end) >= minuteOf(input.end))) {
    fail("metadata-source", "供给元数据来源已变化或不符合本人可编辑范围，请刷新后重试。", 409);
  }
  return supplyMetadata(source);
}

function publishAvailability(ctx, payload) {
  keys(payload, ["coachId", "openSlots", "config", "planning", "blockedExceptions", "editingScope", "weeklyEditingScope"]);
  const coachId = ownCoach(ctx, payload.coachId);
  if (!Array.isArray(payload.openSlots) || payload.openSlots.length > 3e4) fail("invalid", "请提供有效开放时间数组。");
  let weeklyEditingScope;
  if (payload.weeklyEditingScope !== undefined) {
    keys(payload.weeklyEditingScope, ["mode", "start", "end"]);
    weeklyEditingScope = normalizeAvailabilityScope(payload.weeklyEditingScope);
    if (weeklyEditingScope?.mode !== "weekly") fail("invalid-scope", "每周安排记忆范围无效。", 422);
    if (payload.editingScope === undefined) fail("invalid-scope", "每周范围记忆须随当前编辑范围保存。", 422);
  }
  if (payload.editingScope !== undefined) {
    keys(payload.editingScope, ["mode", "start", "end"]);
    const scope = normalizeAvailabilityScope(payload.editingScope);
    if (!scope) fail("invalid-scope", "编辑范围无效，单次安排必须有结束日期。", 422);
    if (scope.mode === "weekly" && weeklyEditingScope && signature(scope) !== signature(weeklyEditingScope)) fail("invalid-scope", "每周范围记忆须与当前每周范围一致。", 422);
    ctx.data.scheduling = withAvailabilityEditingScope(ctx.data.scheduling, coachId, scope, { weeklyEditingScope });
  }
  const config = configFor(ctx.data, coachId, payload.config);
  const nowWall = ctx.time.wall(ctx.now), cutoff = ctx.time.currentMinute(ctx.now);
  const future = (row) => row.date > nowWall.date || row.date === nowWall.date && (!row.start || Number(row.start.slice(0, 2)) * 60 + Number(row.start.slice(3)) >= cutoff);
  const original = ctx.data.slots;
  const originalOverrideIds = new Set(ctx.data.scheduling.dateOverrides.map(row => row.id));
  const closureCompilation = compileAvailabilityClosures(original, Array.isArray(payload.planning?.dateOverrides) ? { ...ctx.data.scheduling, dateOverrides: payload.planning.dateOverrides.map(row => ({ ...row, coachId: row.coachId || coachId })) } : ctx.data.scheduling);
  const closureParents = new Map(closureCompilation.metadataSources);
  const closureFragments = new Map(closureCompilation.slots.map(row => [row.id, row]));
  const originalById = new Map(original.map(row => [row.id, row]));
  const factIds = new Set(original.filter((row) => row.booked || row.coachId !== coachId || !future(row)).map((row) => row.id));
  for (const row of closureCompilation.slots) if (row.booked || row.coachId !== coachId || !future(row)) factIds.add(row.id);
  const ids = /* @__PURE__ */ new Set();
  const open = payload.openSlots.map((input) => {
    keys(input, ["id", "date", "start", "end", "location", "note", "planningSource", "metadataSourceId"]);
    if (Object.hasOwn(input, "planningSource") && !["generated", "manual"].includes(input.planningSource)) fail("invalid", "开放供给来源必须为 generated 或 manual。");
    range(input);
    ctx.time.instant(input.date, input.start);
    ctx.time.instant(input.date, input.end);
    if (!future(input)) fail("past", "不能通过发布覆盖已开始的供给。", 409);
    const location = text(input.location, "开放地点", 200);
    authorizeLocation(ctx.data, coachId, location);
    if (!["Zoom", "Any served rink", ...ctx.data.coachProfiles[coachId].servedRinks].includes(location)) fail("location", "开放地点不属于该教练。");
    const id = input.id || ctx.idFactory();
    text(id, "时段ID", 180);
    if (ids.has(id) || factIds.has(id)) fail("id-conflict", "时段ID重复或与既有事实冲突。", 409);
    ids.add(id);
    const expectedFragment = closureFragments.get(id);
    const closureParent = closureParents.get(id);
    const closureSource = originalById.get(closureParent);
    // This is a server-derived split of its original record, not a client
    // metadataSourceId claim. Future cuts may retain metadata on the untouched
    // past portion of an already-started broad supply record.
    const closureMetadata = closureSource && !closureSource.booked && closureSource.coachId === coachId
      && String(closureSource.status || '').trim().toLowerCase() !== 'cancelled'
      && expectedFragment.date === input.date && expectedFragment.start === input.start && expectedFragment.end === input.end && expectedFragment.location === input.location
      ? supplyMetadata(closureSource) : {};
    const inherited = Object.hasOwn(input, "metadataSourceId")
      ? inheritedSupplyMetadata(input, originalById.get(input.metadataSourceId), coachId, future) : {};
    const previous = original.find((row) => row.id === id && !row.booked && row.coachId === coachId);
    const retained = previous && Object.hasOwn(input, "metadataSourceId") ? supplyMetadata(previous) : { ...previous };
    const fields = copy(input);
    // Command-only reference: canonical supply contains inherited values, not
    // an obsolete pointer after the parent is replaced by its new fragments.
    delete retained.metadataSourceId;
    delete fields.metadataSourceId;
    return { ...copy(closureMetadata), ...copy(inherited), ...retained, ...fields, id, coachId, location, booked: false, availabilityLocation: location };
  });
  const dates = new Set([...original.filter((row) => row.coachId === coachId && future(row)), ...open].map((row) => row.date));
  if (payload.planning) {
    keys(payload.planning, ["locks", "blocks", "templates", "dateOverrides"]);
    for (const [key, rows] of Object.entries(payload.planning)) {
      if (!Array.isArray(rows) || rows.length > 3e4) fail("invalid", "排程占用必须是数组。");
      const preserved = ctx.data.scheduling[key].filter((row) => row.coachId !== coachId || row.date && !future(row));
      const ownIds = /* @__PURE__ */ new Set();
      const candidates = rows.map((input) => {
        object(input,"排程项");
        if (input.coachId && input.coachId !== coachId) fail("forbidden", "不能发布其它教练的占用。", 403);
        if (Object.hasOwn(input, "reopensClosureIds") && (key !== "dateOverrides" || input.kind !== "open" || !Array.isArray(input.reopensClosureIds) || input.reopensClosureIds.some(id => typeof id !== "string" || !id))) fail("invalid", "重新开放的关闭来源无效。", 422);
        if (isAvailabilityClosure(input) && (key !== "dateOverrides" || !validAvailabilityClosure(input))) fail("invalid", "日历关闭例外无效。", 422);
        if (input.date) {
          if (!isCalendarDate(input.date)) fail("invalid-range", "占用日期无效。");
          if (input.kind === "lunch-policy") {
            if (key !== "dateOverrides") fail("invalid", "日期午休策略须位于 dateOverrides。");
            // The complete installed candidate is validated at the day authority
            // below, without normalizing malformed lunch into global defaults.
          }
          else if (input.kind === "optimization-basis") {
            if (!Array.isArray(input.ranges)) fail("invalid", "优化基础范围无效。");
            for (const part of input.ranges) range({ ...part, date: input.date });
          } else {
            range(input);
            ctx.time.instant(input.date, input.start);
            ctx.time.instant(input.date, input.end);
            if (input.kind === "open") authorizeLocation(ctx.data, coachId, input.location);
          }
          if (input.date < nowWall.date || input.date === nowWall.date && input.start && !future(input)) fail("past", "不能改写已开始的占用。", 409);
          dates.add(input.date);
        } else if (key !== "templates") fail("invalid", "占用日期缺失。");
        if (key === "templates" && !Object.hasOwn(input, "workWeek")) {
          const prior = ctx.data.scheduling.templates.find(row => row.coachId === coachId && row.id === input.id);
          if (!prior || signature({ ...prior, coachId }) !== signature({ ...input, coachId })) fail("invalid-template", "非周规则旧模板只能原样保留。", 422);
        }
        if (key === "templates" && Object.hasOwn(input, "workWeek")) {
          if (!isCalendarDate(input.effectiveFrom) || ![undefined, null, ""].includes(input.effectiveUntil) && (!isCalendarDate(input.effectiveUntil) || input.effectiveUntil < input.effectiveFrom)
            || !Array.isArray(input.workWeek) || input.workWeek.length > 1000) fail("invalid-template", "每周规则日期或范围无效。", 422);
          for (const part of input.workWeek) {
            if (!Number.isInteger(part.weekday) || part.weekday < 0 || part.weekday > 6) fail("invalid-template", "每周规则星期无效。", 422);
            range({ ...part, date: input.effectiveFrom });
            authorizeLocation(ctx.data, coachId, part.location);
          }
        }
        const id = input.id || ctx.idFactory();
        if (ownIds.has(id) || preserved.some((row) => row.id === id)) fail("id-conflict", "排程ID重复。", 409);
        ownIds.add(id);
        return { ...copy(input), coachId, id };
      });
      ctx.data.scheduling[key] = [...preserved, ...candidates];
    }
  }
  if (payload.blockedExceptions) {
    if (!Array.isArray(payload.blockedExceptions)) fail("invalid", "不可预约列表无效。");
    ctx.data.blockedExceptions = [...ctx.data.blockedExceptions.filter((row) => row.coachId !== coachId || !future(row)), ...payload.blockedExceptions.map((input) => {
      keys(input, ["id", "date", "start", "end", "note", "reason"]);
      if (Object.hasOwn(input, "reason") && (typeof input.reason !== "string" || input.reason.length > 2000)) fail("invalid", "不可预约说明须为最多2000字符的字符串。");
      range(input);
      if (!future(input)) fail("past", "不能覆盖已开始的不可预约。", 409);
      const previous = input.id ? ctx.data.blockedExceptions.find((row) => row.id === input.id) : null;
      if (previous && previous.coachId !== coachId) fail("id-conflict", "不可预约ID属于其它教练。", 409);
      const blocked = { ...previous, ...copy(input), id: input.id || ctx.idFactory(), coachId, location: "Unavailable" };
      if (original.some((row) => row.coachId === coachId && active(row) && overlaps(row, blocked))) fail("booking-protected", "不可预约与既有预约重叠。", 409);
      dates.add(input.date);
      return blocked;
    })];
  }
  const blockedIds = /* @__PURE__ */ new Set();
  for (const row of ctx.data.blockedExceptions) {
    if (blockedIds.has(row.id)) fail("id-conflict", "不可预约ID重复。", 409);
    blockedIds.add(row.id);
  }
  const newReplacementIds = new Set(ctx.data.scheduling.dateOverrides.filter(row => row.coachId === coachId && row.purpose === 'paste' && isAvailabilityClosure(row) && !originalOverrideIds.has(row.id)).map(row => row.id));
  const retainedPlanning = { ...ctx.data.scheduling, dateOverrides: ctx.data.scheduling.dateOverrides.map(row => Array.isArray(row.reopensClosureIds)
    ? { ...row, reopensClosureIds: row.reopensClosureIds.filter(id => !newReplacementIds.has(id)) } : row) };
  const retainedFacts = applyAvailabilityClosures(original.filter(row => row.booked || row.coachId !== coachId || !future(row)), retainedPlanning);
  ctx.data.slots = [...retainedFacts.filter(row => row.booked || !ids.has(row.id)), ...clipOpenAroundBookings(open, original, ctx.idFactory)];
  ctx.data.slots = applyAvailabilityClosures(ctx.data.slots, ctx.data.scheduling);
  // Editing context is metadata, not an instruction to bind or expire supply.
  // Templates and dated exceptions above carry the actual rule changes; dated
  // query/booking resolution derives weekly supply from those saved rules.
  ctx.data.scheduling.configs[coachId] = config;
  validatePublishedCandidate(ctx.data, coachId, [...dates], config, ctx.now, ctx.time);
  ctx.data.scheduling.generatedConfigFingerprints[coachId] = schedulingConfigFingerprint(config);
  return { coachId, publishedOpenSlots: open.length, bookingsPreserved: true };
}
function coachCommand(ctx, type, payload) {
  if (type === "save-profile" || type === "admin-save-coach-profile") return saveProfile(ctx, payload, type === "admin-save-coach-profile");
  if (type === "publish-availability") return publishAvailability(ctx, payload);
  if (type === "create-unavailable") {
    keys(payload, ["coachId", "date", "start", "end", "note"]);
    const coachId = ownCoach(ctx, payload.coachId);
    range(payload);
    if (ctx.time.instant(payload.date, payload.end) <= ctx.now) fail("past", "不可预约时间已经结束。");
    if (payload.note !== void 0 && (typeof payload.note !== "string" || payload.note.length > 2000)) fail("invalid", "不可预约备注须为最多2000字符的文字。");
    const block2 = { id: ctx.idFactory(), coachId, date: payload.date, start: payload.start, end: payload.end, note: payload.note || "", location: "Unavailable" };
    if (ctx.data.slots.some((row) => active(row) && row.coachId === coachId && overlaps(row, block2))) fail("booking-protected", "不能将已有预约标为不可预约。", 409);
    ctx.data.blockedExceptions.push(block2);
    return { id: block2.id };
  }
  keys(payload, ["id"]);
  const block = ctx.data.blockedExceptions.find((row) => row.id === payload.id);
  if (!block) fail("not-found", "不可预约记录不存在。", 404);
  ownCoach(ctx, block.coachId);
  ctx.data.blockedExceptions = ctx.data.blockedExceptions.filter((row) => row.id !== block.id);
  return { id: block.id, removed: true };
}
export {
  coachCommand,
  ownCoach
};
