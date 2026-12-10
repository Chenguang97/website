import { withAvailabilityEditingScope } from './availability-scope.mjs';
import { templateForDate } from './weekly-supply.mjs';
import { availabilityDisplayDefaults } from "./availability-slot.mjs";
import { schedulingConfigFingerprint } from "./scheduling-config.mjs";
import { slotSort, isCancelledBooking } from "./scheduling.mjs";
import { looseMinuteOf as minutesFromTime } from "./calendar-primitives.mjs";
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const record = value => value && typeof value === "object" && !Array.isArray(value);

// Immutable inputs selected by the owner: draft/published schedule, saved
// profile, lesson/effectiveConfig, actorId/revision and one captured clock.
// This module cannot confirm a submission or commit state.
// Pre-submit Undo entries can retain unsubmitted portions, but cannot undo
// fields already accepted by this command. The capture is only a path mask;
// the selective wire basis remains the sole acknowledgement basis.
export function acknowledgedAvailabilityHistory(snapshot, captured, basis, confirmed) {
  if (sameValue(captured, basis)) return confirmed;
  // A pre-submit entry predating a partially submitted entity has no retained
  // field edit to restore. It follows the accepted entity, not a phantom delete.
  if (snapshot === undefined && record(captured) && record(basis) && record(confirmed)) return confirmed;
  if (record(captured) && record(basis) && record(confirmed)) {
    const keys = new Set([...Object.keys(confirmed), ...Object.keys(captured), ...Object.keys(basis), ...Object.keys(snapshot || {})]);
    return Object.fromEntries([...keys].flatMap(key => {
      const value = acknowledgedAvailabilityHistory(snapshot?.[key], captured[key], basis[key], confirmed[key]);
      return value === undefined ? [] : [[key, value]];
    }));
  }
  const identified = key => [captured, basis, confirmed].every(rows => Array.isArray(rows) && rows.every(row => record(row) && typeof row[key] === "string"));
  const key = identified("id") ? "id" : identified("name") ? "name" : null;
  if (key) {
    const maps = [snapshot || [], captured, basis, confirmed].map(rows => new Map(rows.map(row => [row[key], row])));
    const ids = new Set(maps.flatMap(map => [...map.keys()]));
    return [...ids].flatMap(id => {
      const value = acknowledgedAvailabilityHistory(...maps.map(map => map.get(id)));
      return value === undefined ? [] : [value];
    });
  }
  return snapshot;
}
function orderSubmittedRows(raw, rows) {
  const position = new Map(raw.map((row, index) => [row.id, index]));
  return rows.sort((a, b) => (position.get(a.id) ?? raw.length) - (position.get(b.id) ?? raw.length));
}
// A submission basis describes only the portion represented by the wire DTO.
// Preserve raw key order for the existing JSON comparisons, but never copy an
// unsent raw field simply because it existed when Save was clicked.
function serviceSubmissionValue(raw, sent) {
  if (record(raw) && record(sent)) {
    const keys = new Set([...Object.keys(raw), ...Object.keys(sent)]);
    return Object.fromEntries([...keys].filter(key => Object.hasOwn(sent, key))
      .map(key => [key, serviceSubmissionValue(raw[key], sent[key])]));
  }
  if (Array.isArray(raw) && Array.isArray(sent)) return sent.map((value, index) => serviceSubmissionValue(raw[index], value));
  return sent;
}
// Array.find selected the first matching raw row (including duplicate IDs).
// Preserve that compatibility while indexing identified DTO/planning rows once.
function firstRecordsById(rows) {
  const result = new Map();
  for (const row of rows) {
    const id = row.id;
    // Unlike Map equality, the original strict comparison never matched NaN.
    if (id === id && !result.has(id)) result.set(id, row);
  }
  return result;
}
function submittedServiceRows(context, coachId, raw, published, rows, kind, compiledSourceIds = []) {
  const saved = new Map(published.map(row => [row.id, row]));
  const rawById = firstRecordsById(raw);
  const compiledIds = new Set(compiledSourceIds);
  const sameRange = (a, b) => a.date === b.date && a.start === b.start && a.end === b.end && (kind === "blocked" || a.location === b.location && (a.note || "") === (b.note || ""));
  const localFor = row => row.id ? rawById.get(row.id) : raw.find(local => local.coachId === coachId && sameRange(local, row));
  const sentIds = new Set(rows.map(row => localFor(row)?.id || row.id));
  const basis = raw.flatMap(row => !sentIds.has(row.id) && saved.has(row.id) ? [saved.get(row.id)] : []);
  for (const row of rows) {
    const local = localFor(row), previous = compiledIds.has(row.id || local?.id) ? undefined : saved.get(row.id || local?.id);
    const wireFields = Object.fromEntries(Object.entries(row).filter(([key]) => key !== "metadataSourceId"));
    const value = { ...previous, ...wireFields, id: row.id || local?.id, coachId };
    if (kind === "open") {
      value.booked = false;
      value.availabilityLocation = row.location;
      const generated = availabilityDisplayDefaults({ local, submitted: row, coachId,
        profile: context.profile, lesson: context.lesson, constructionKind: Object.hasOwn(context.displayKinds || {}, local?.id) ? context.displayKinds[local.id] : undefined });
      if (generated) {
        for (const [key, derived] of Object.entries(generated)) {
          if (!Object.hasOwn(row, key) && Object.hasOwn(local || {}, key) && sameValue(local[key], derived)) value[key] = local[key];
        }
      }
    } else value.location = "Unavailable";
    // These identities are supplied by the server, not editable wire metadata.
    // A raw absent derived field is equivalent to the server's canonical value.
    for (const key of kind === "open" ? ["availabilityLocation"] : ["location"]) {
      if (local && !Object.hasOwn(local, key)) delete value[key];
    }
    if (local && !Object.hasOwn(local, "note") && value.note === "") delete value.note;
    if (kind === "open" && local?.note === "" && !Object.hasOwn(value, "note")) value.note = "";
    basis.push(serviceSubmissionValue(local, value));
  }
  return orderSubmittedRows(raw, basis);
}
function canInheritServiceMetadata(source, row, coachId, clock) {
  const cutoff = clock.now.getHours() * 60 + clock.now.getMinutes() + (clock.now.getSeconds() ? 1 : 0);
  return source && !source.booked && !isCancelledBooking(source) && source.coachId === coachId
    && source.date === row.date && source.location === row.location && source.start <= row.start && source.end >= row.end
    && (source.date > clock.today || source.date === clock.today && minutesFromTime(source.start) >= cutoff);
}
// Changed fragment IDs may inherit unchanged saved metadata on the server.
// Acknowledge those fields ONLY when every actual confirmed part contains the
// original saved value and the captured raw value was unchanged. New/edited
// unsent fields, missing metadata and fully closed rows never qualify.
export function confirmedServiceAvailabilityBasis(submission, next) {
  let availability = submission.availability;
  if (submission.closureMetadata?.length) {
    const facts = new Map(next.slots.map(row => [row.id, row]));
    const originals = new Map(submission.availabilityAtCapture.slots.map(row => [row.id, row]));
    const lineage = new Map(submission.closureMetadata.map(item => [item.id, item.saved]));
    const represented = new Set(availability.slots.map(row => row.id));
    const preservedFragments = submission.closureMetadata.flatMap(({ id }) => {
      const raw = originals.get(id), fact = facts.get(id);
      if (represented.has(id) || !raw || !fact || fact.booked || fact.coachId !== submission.coachId || !sameValue(raw, serviceSubmissionValue(raw, fact))) return [];
      return [raw];
    });
    availability = { ...availability, slots: [...availability.slots, ...preservedFragments].map(row => {
      const saved = lineage.get(row.id), raw = originals.get(row.id), fact = facts.get(row.id);
      if (!saved || !raw || !fact || fact.booked || fact.coachId !== submission.coachId) return row;
      const inherited = Object.fromEntries(Object.entries(saved).filter(([key, value]) => !['id','date','start','end','coachId','booked','student','status','consumedAvailabilitySlots','cancellation','cancelledAt','cancelledBy','bookedAt','studentUserId','version','specialRequestId'].includes(key)
        && Object.hasOwn(raw, key) && sameValue(raw[key], value) && Object.hasOwn(fact, key) && sameValue(fact[key], value)));
      return { ...row, ...inherited };
    }) };
  }
  if (submission.weeklyDerivations?.length) {
    const facts = new Map(next.slots.map(row => [row.id, row]));
    const derivations = new Map(submission.weeklyDerivations.map(item => [item.id, item]));
    const originals = new Map(submission.availabilityAtCapture.slots.map(row => [row.id, row]));
    availability = { ...availability, slots: availability.slots.map(row => {
      const proof = derivations.get(row.id), fact = facts.get(row.id);
      if (!proof || !fact || fact.booked || fact.coachId !== submission.coachId
          || !sameValue(templateForDate(next.scheduling, submission.coachId, fact.date), proof.template)
          || !['date', 'start', 'end', 'location'].every(key => fact[key] === proof.expected[key])) return row;
      // Only private kernel provenance can map a captured cache field back to
      // its raw shape, and only after this receipt confirms its canonical value.
      const fields = Object.fromEntries(Object.entries(proof.fields).filter(([key]) =>
        sameValue(fact[key], proof.expected[key])));
      return serviceSubmissionValue(originals.get(row.id), { ...row, ...fields });
    }) };
  }
  if (!submission.acceptedSafety) return availability;
  const facts = new Map(next.slots.map(row => [row.id, row]));
  const originals = new Map(submission.availabilityAtCapture.slots.map(row => [row.id, row]));
  const inherited = new Map();
  for (const source of submission.acceptedSafety.inheritance) {
    const parts = source.partIds.map(id => facts.get(id));
    if (!parts.length || parts.some(row => !row || row.booked || row.coachId !== submission.coachId)) continue;
    const raw = originals.get(source.id);
    inherited.set(source.id, Object.fromEntries(Object.entries(source.saved).filter(([key, value]) =>
      Object.hasOwn(raw, key) && sameValue(raw[key], value) && parts.every(row => Object.hasOwn(row, key) && sameValue(row[key], value)))));
  }
  const slots = availability.slots.map(row => {
    const fields = inherited.get(row.id);
    if (!fields) return row;
    const additions = Object.fromEntries(Object.entries(fields).filter(([key]) => !Object.hasOwn(row, key)));
    return serviceSubmissionValue(originals.get(row.id), { ...row, ...additions });
  });
  return { ...availability, slots };
}
// A user-confirmed safe compilation is an explicit operation context, never
// an inference from omitted wire rows. Its revision/scope and row provenance
// are checked before capture; no draft is changed until a confirmed receipt.
function captureAcceptedServiceSafety(context, coachId, candidate, accepted) {
  const fail = (reason = "safety") => ({ ok: false, reason, message: "安全关闭方案与当前草稿不一致，请重新检查后确认保存。" });
  if (!accepted?.ok || !Number.isFinite(accepted.closedMinutes) || accepted.closedMinutes <= 0 || !Array.isArray(accepted.safe)
      || !Array.isArray(candidate?.openSlots) || !record(accepted.metadataSources) || candidate.coachId && candidate.coachId !== coachId) return fail();
  if (accepted.actorId !== context.actorId || accepted.coachId !== coachId) return fail("safety-scope");
  if (accepted.basis !== context.revision) return fail("safety-stale");
  const raw = context.draft.slots, rawById = new Map(raw.map(row => [row.id, row]));
  const safeById = new Map(), sources = new Map(), pieces = new Map();
  const equals = (a, b) => sameValue(a, serviceSubmissionValue(a, b));
  const metadata = row => Object.fromEntries(Object.entries(row).filter(([key]) => !["id", "start", "end"].includes(key)));
  for (const row of accepted.safe) {
    if (!record(row) || typeof row.id !== "string" || safeById.has(row.id)) return fail();
    safeById.set(row.id, row);
    if (row.booked || row.coachId !== coachId) {
      if (!equals(rawById.get(row.id), row)) return fail();
      continue;
    }
    const source = rawById.get(accepted.metadataSources[row.id]);
    if (!source || source.booked || source.coachId !== coachId || source.date !== row.date || source.location !== row.location
        || source.start > row.start || source.end < row.end || row.start >= row.end || !equals(metadata(source), metadata(row))) return fail();
    sources.set(row.id, source);
    if (!pieces.has(source.id)) pieces.set(source.id, []);
    if (pieces.get(source.id).some(part => part.start < row.end && row.start < part.end)) return fail();
    pieces.get(source.id).push(row);
  }
  const minutes = rows => rows.filter(row => !row.booked && row.coachId === coachId)
    .reduce((sum, row) => sum + minutesFromTime(row.end) - minutesFromTime(row.start), 0);
  if (minutes(raw) - minutes(accepted.safe) !== accepted.closedMinutes) return fail();
  // A safe plan cannot authorize replacing booking/foreign facts.
  if (raw.some(row => (row.booked || row.coachId !== coachId) && !safeById.has(row.id))) return fail();
  if (Object.keys(accepted.metadataSources).some(id => !sources.has(id)) || sources.size !== Object.keys(accepted.metadataSources).length) return fail();
  const publishedSources = new Map(context.published.slots.map(row => [row.id, row]));
  let lineageClock = null;
  const sentIds = new Set();
  for (const row of candidate.openSlots) {
    const safe = safeById.get(row.id);
    if (!safe || safe.booked || safe.coachId !== coachId || sentIds.has(row.id)) return fail();
    sentIds.add(row.id);
    for (const [key, value] of Object.entries(row)) {
      if (key === "metadataSourceId") {
        lineageClock ||= context.clock;
        if (value !== accepted.metadataSources[row.id] || !canInheritServiceMetadata(publishedSources.get(value), row, coachId, lineageClock)) return fail("safety-source");
        continue;
      }
      if (key === "note" && (value === "" || value === undefined) && (safe.note === "" || safe.note === undefined)) continue;
      if (!Object.hasOwn(safe, key) || !equals(safe[key], value)) return fail();
    }
    if (!["date", "start", "end", "location"].every(key => row[key] === safe[key])) return fail();
  }
  const compiled = new Set(), basisRows = [];
  for (const source of raw.filter(row => !row.booked && row.coachId === coachId)) {
    const parts = pieces.get(source.id) || [];
    const changed = parts.length !== 1 || parts[0].id !== source.id || parts[0].start !== source.start || parts[0].end !== source.end;
    // Any retained safe part not actually sent is still an unsubmitted edit.
    if (!changed || parts.some(row => !sentIds.has(row.id))) continue;
    compiled.add(source.id);
    const sent = candidate.openSlots.filter(row => sources.get(row.id)?.id === source.id);
    const keys = new Set(["id", "date", "start", "end", "location", ...sent.flatMap(row => Object.keys(row))]);
    // Closing the entire supply row explicitly deletes its known provenance.
    // Text/unknown metadata is not silently swept into that geometry mask.
    if (!parts.length && ["manual", "generated"].includes(source.planningSource)) keys.add("planningSource");
    basisRows.push(Object.fromEntries([...keys].filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]])));
  }
  const published = new Map(context.published.slots.map(row => [row.id, row]));
  const inheritance = [...compiled].filter(id => published.has(id)).map(id => ({ id, saved: published.get(id), partIds: (pieces.get(id) || []).map(row => row.id) }));
  return { ok: true, accepted, inheritance, sourceIds: [...compiled], basisRows: [...candidate.openSlots.filter(row => !compiled.has(sources.get(row.id)?.id)), ...basisRows] };
}
function submittedServiceConfig(context, coachId, sent) {
  const raw = context.draft.scheduling.configs[coachId];
  if (!record(sent)) return sent;
  const effective = context.effectiveConfig;
  if (!raw) return sameValue(sent, effective) ? undefined : sent;
  let value = sent;
  // The established availability-source projection deliberately ignores old
  // optimizer participation/windows. Only these known semantics map back to
  // raw values; omitted unknown/config fields are never acknowledged this way.
  if (raw.workHoursSource === "availability" && sent.workHoursSource === "availability" && Array.isArray(sent.locations)) {
    value = { ...sent, locations: sent.locations.map(place => {
      const local = raw.locations?.find(item => item.name === place.name);
      if (!local) return place;
      return { ...place,
        ...(Array.isArray(place.windows) && place.windows.length === 0 && Object.hasOwn(local, "windows") ? { windows: local.windows } : {}),
        ...(place.included === true && Object.hasOwn(local, "included") ? { included: local.included } : {}),
      };
    }) };
  }
  // Match locations by name rather than their transient payload order.
  const orderedRaw = Array.isArray(value.locations) ? { ...raw, locations: value.locations.map(place => raw.locations?.find(item => item.name === place.name)) } : raw;
  const basis = serviceSubmissionValue(orderedRaw, value);
  // Missing persisted defaults are another read projection, not a local edit.
  // Only defaults actually present in the effective config and exactly sent
  // qualify; unknown or genuinely different supplied values never do.
  for (const key of Object.keys(basis)) {
    if (!Object.hasOwn(raw, key) && Object.hasOwn(effective, key) && sameValue(sent[key], effective[key])) delete basis[key];
  }
  for (const place of basis.locations || []) {
    const local = raw.locations?.find(item => item.name === place.name);
    const projected = effective.locations.find(item => item.name === place.name);
    if (local && projected) for (const key of Object.keys(place)) {
      if (!Object.hasOwn(local, key) && Object.hasOwn(projected, key) && sameValue(place[key], projected[key])) delete place[key];
    }
  }
  return basis;
}
function submittedServiceAvailability(context, coachId, payload, compilation = null) {
  const slots = Array.isArray(payload.openSlots)
    ? submittedServiceRows(context, coachId, context.draft.slots, context.published.slots, compilation?.basisRows || payload.openSlots, "open", compilation?.sourceIds).sort(slotSort)
    : context.published.slots;
  const scheduling = payload.editingScope !== undefined
    ? withAvailabilityEditingScope(context.published.scheduling, coachId, payload.editingScope, { weeklyEditingScope: payload.weeklyEditingScope })
    : { ...context.published.scheduling };
  if (record(payload.config)) {
    scheduling.configs = { ...scheduling.configs, [coachId]: submittedServiceConfig(context, coachId, payload.config) };
    const fingerprint = context.draft.scheduling.generatedConfigFingerprints[coachId];
    if (fingerprint === schedulingConfigFingerprint(payload.config)) scheduling.generatedConfigFingerprints = { ...scheduling.generatedConfigFingerprints, [coachId]: fingerprint };
  }
  for (const [key, value] of Object.entries(payload.planning || {})) {
    if (!Array.isArray(value)) continue; // Backend validation owns malformed DTOs.
    // Planning DTO arrays replace only this coach's editable rows. Unchanged
    // immutable/foreign facts omitted by the future-only DTO remain the basis.
    const sentIds = new Set(value.map(row => row.id));
    const rawById = firstRecordsById(context.draft.scheduling[key] || []);
    const facts = (context.published.scheduling[key] || []).filter(row => !sentIds.has(row.id) &&
      (row.coachId !== coachId || (context.draft.scheduling[key] || []).some(local => local.id === row.id && sameValue(local, row))));
    scheduling[key] = orderSubmittedRows(context.draft.scheduling[key] || [], [...facts, ...value.map(row => serviceSubmissionValue(rawById.get(row.id), { ...row, coachId }))]);
  }
  const blockedExceptions = Array.isArray(payload.blockedExceptions)
    ? submittedServiceRows(context, coachId, context.draft.blockedExceptions, context.published.blockedExceptions, payload.blockedExceptions, "blocked")
    : context.published.blockedExceptions;
  return { slots, scheduling, blockedExceptions };
}

export function compileAvailabilitySubmission(context, coachId, payload, acceptedSafety) {
  let safety = null;
  if (acceptedSafety !== undefined) {
    safety = captureAcceptedServiceSafety(context, coachId, payload, acceptedSafety);
    if (!safety.ok) return safety;
  }
  const availability = submittedServiceAvailability(context, coachId, payload, safety);
  const weeklyDerivations = [];
  // Editing mode is only metadata. Confirm derived cache provenance against
  // the actual submitted rules/DTO, without simulating a mode-driven lifetime
  // rewrite that the server must never perform.
  const expected = new Map(availability.slots.map(row => [row.id, row]));
  for (const raw of context.draft.slots) {
    const fields = context.weeklyMetadata?.[raw.id], fact = expected.get(raw.id);
    const template = templateForDate(availability.scheduling, coachId, raw.date);
    if (!raw.booked && raw.coachId === coachId && fields && fact && template) weeklyDerivations.push({
      id: raw.id, fields, template,
      expected: Object.fromEntries(['date', 'start', 'end', 'location', 'weeklyTemplateId', 'weekday']
        .filter(key => Object.hasOwn(fact, key)).map(key => [key, fact[key]])),
    });
  }
  // Keep the raw selective submission basis. Derived rows absent from the
  // draft are receipt additions, not already-existing draft rows; treating them
  // as the latter would suppress their adoption during three-way rebase.
  return { ok: true, availability, safety, weeklyDerivations };
}

export function compileAvailabilityPublication(context, coachId, payload, accepted) {
  const safety = captureAcceptedServiceSafety(context, coachId, payload, accepted);
  if (!safety.ok) return safety;
  const saved = new Map(context.published.slots.map(row => [row.id, row]));
  const openSlots = payload.openSlots.map(row => {
    const source = saved.get(accepted.metadataSources[row.id]);
    return source && row.id !== source.id && canInheritServiceMetadata(source, row, coachId, context.clock)
      ? { ...row, metadataSourceId: source.id } : row;
  });
  return { ok: true, candidate: { ...payload, openSlots }, acceptedSafety: accepted };
}
