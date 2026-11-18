import { reconcileAvailabilityDraft, reconcileBlockedDraft, reconcilePlanningDraft } from "./schedule-draft.mjs";
import { rebaseAvailabilityModel } from "./availability-provenance.mjs";
import { slotSort } from "./scheduling.mjs";
import { rebaseServiceProfile } from "./profile-rebase.mjs";
import { confirmedServiceAvailabilityBasis, acknowledgedAvailabilityHistory } from "./availability-publication.mjs";
const sameProfileValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function rebaseScheduleReceipt(draft, basis, next) {
  return {
    slots: reconcileAvailabilityDraft(draft.slots, basis.slots, next.slots).slice().sort(slotSort),
    scheduling: reconcilePlanningDraft(draft.scheduling, basis.scheduling, next.scheduling),
    blockedExceptions: reconcileBlockedDraft(draft.blockedExceptions, basis.blockedExceptions, next.blockedExceptions),
  };
}

// Computes one atomic owner candidate. No identity authority, token store,
// versions or commit capability is available in this pure receipt calculation.
export function deriveServiceReceipt({ draft, published, next, confirmed, submission,
  profileDraft, profileDirty, profiles, profileSequence, fallbackProfiles,
  historyInput, availabilityModel, recurringInput, recurringVersion }) {
  const basis = submission?.resource === "availability" ? confirmedServiceAvailabilityBasis(submission, next) : published;
  const submissionMatches = submission?.resource === "availability" ? sameProfileValue(submission.availabilityAtCapture, basis) : submission?.matches;
  const current = draft;
  const schedule = rebaseScheduleReceipt(current, basis, next);
  const exact = JSON.stringify(current) === JSON.stringify(basis);
  const model = !exact && availabilityModel ? rebaseAvailabilityModel(availabilityModel,
    { slots: basis.slots, planning: basis.scheduling, blocked: basis.blockedExceptions },
    { slots: next.slots, planning: next.scheduling, blocked: next.blockedExceptions }) : null;
  let localProfile = profileDraft, dirty = profileDirty;
  if (localProfile) {
    const id = localProfile.coachId;
    const profileBasis = submission?.resource === "profile" && submission.coachId === id ? submission.profile : profiles[id];
    localProfile = rebaseServiceProfile(localProfile, profileBasis, confirmed.coachProfiles[id] || fallbackProfiles[id]);
    if (submission?.resource === "profile" && submission.coachId === id && profileSequence === submission.profileSequence && submission.matches) { localProfile = null; dirty = false; }
  }
  let history = historyInput;
  if (submission) {
    const type = submission.resource === "profile" ? "coach-profile" : "availability";
    history = history.filter(snapshot => snapshot.type !== type || !submissionMatches || !submission.history.has(snapshot)).map(snapshot => {
      if (snapshot.type !== type) return snapshot;
      if (type === "coach-profile" && snapshot.coachProfileDraft?.coachId === submission.coachId) {
        const saved = confirmed.coachProfiles[submission.coachId] || fallbackProfiles[submission.coachId];
        const rebased = rebaseServiceProfile(snapshot.coachProfileDraft, submission.profile, saved);
        return { ...snapshot, coachProfileDraft: rebased, serviceProfileBasis: saved, hasUnsavedProfileChanges: JSON.stringify(rebased) !== JSON.stringify(saved) };
      }
      if (type === "availability") {
        const local = submission.history.has(snapshot)
          ? acknowledgedAvailabilityHistory(snapshot, submission.availabilityAtCapture, basis, next) : snapshot;
        const rebased = rebaseScheduleReceipt(local, submission.history.has(snapshot) ? next : basis, next);
        return { ...snapshot, ...rebased, publishedSlots: next.slots, publishedScheduling: next.scheduling, publishedBlockedExceptions: next.blockedExceptions,
          availabilityModel: snapshot.availabilityModel ? rebaseAvailabilityModel(snapshot.availabilityModel,
            { slots: basis.slots, planning: basis.scheduling, blocked: basis.blockedExceptions },
            { slots: next.slots, planning: next.scheduling, blocked: next.blockedExceptions }) : null };
      }
      return snapshot;
    });
  }
  const recurring = submission?.resource === "availability" && (exact || submissionMatches && submission.recurringVersion === recurringVersion)
    ? recurringInput.filter(key => !submission.recurring.includes(key)) : recurringInput;
  return { schedule, availabilityModel: model, profileDraft: localProfile, profileDirty: dirty, history, recurring };
}
