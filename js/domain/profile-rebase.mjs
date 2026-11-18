// Field-wise receipt rebase for a profile, not the schedule record merge.
const sameProfileValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const record = value => value && typeof value === "object" && !Array.isArray(value);
export function rebaseServiceProfile(local, basis, confirmed) {
  if (sameProfileValue(local, basis)) return confirmed;
  if (record(local) && record(basis) && record(confirmed)) {
    return Object.fromEntries([...new Set([...Object.keys(local), ...Object.keys(basis), ...Object.keys(confirmed)])].flatMap(key => {
      const value = rebaseServiceProfile(local[key], basis[key], confirmed[key]);
      return value === undefined ? [] : [[key, value]];
    }));
  }
  const identified = value => Array.isArray(value) && value.every(item => record(item) && typeof item.id === "string");
  if (identified(local) && identified(basis) && identified(confirmed)) {
    const old = new Map(basis.map(item => [item.id, item])), next = new Map(confirmed.map(item => [item.id, item]));
    const ids = new Set(local.map(item => item.id));
    return [...local.flatMap(item => {
      const value = rebaseServiceProfile(item, old.get(item.id), next.get(item.id));
      return value === undefined ? [] : [value];
    }), ...confirmed.filter(item => !old.has(item.id) && !ids.has(item.id))];
  }
  return local;
}

export function stripServiceProfileIdentity(profile) {
  return Object.fromEntries(Object.entries(profile || {}).filter(([key]) => !["id", "coachId", "unavailable"].includes(key)));
}
