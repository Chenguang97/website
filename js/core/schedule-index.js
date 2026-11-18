// Index immutable slot/block snapshots once. Maps stay private; callers only get
// frozen candidate arrays sharing the already immutable records.
export function createScheduleIndex(records) {
  const coaches = new Map();
  const days = new Map();
  for (const record of records) {
    if (!coaches.has(record.coachId)) coaches.set(record.coachId, []);
    coaches.get(record.coachId).push(record);
    const key = JSON.stringify([record.coachId, record.date]);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(record);
  }
  for (const values of [...coaches.values(), ...days.values()]) Object.freeze(values);
  const empty = Object.freeze([]);
  return Object.freeze({
    forCoach: (coachId) => coaches.get(coachId) || empty,
    forDay: (coachId, date) => days.get(JSON.stringify([coachId, date])) || empty,
  });
}

const snapshotIndexes = new WeakMap();
export function indexScheduleSnapshot(records) {
  if (!snapshotIndexes.has(records)) snapshotIndexes.set(records, createScheduleIndex(records));
  return snapshotIndexes.get(records);
}
