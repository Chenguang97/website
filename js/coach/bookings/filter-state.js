// null is the default/all selection; an explicit [] matches nobody.
let appliedStudentKeys = null;
let activeScope = "records";
const scopeSelections = { records: null, requests: null, requestHistory: null };

export function selectCoachBookingFilterScope(scope, { inheritFrom = null } = {}) {
  if (scope === activeScope) return;
  scopeSelections[activeScope] = appliedStudentKeys?.slice() ?? null;
  if (inheritFrom) scopeSelections[scope] = getAppliedCoachBookingStudentKeys(inheritFrom);
  activeScope = scope;
  appliedStudentKeys = scopeSelections[scope]?.slice() ?? null;
}

export function getAppliedCoachBookingStudentKeys(scope = activeScope) {
  return (scope === activeScope ? appliedStudentKeys : scopeSelections[scope])?.slice() ?? null;
}

export function setAppliedCoachBookingStudentKeys(studentKeys, availableStudents = []) {
  if (studentKeys === null) { appliedStudentKeys = null; return null; }
  const availableKeys = new Set(availableStudents.map((student) => student.key));
  const uniqueKeys = [...new Set(studentKeys)].filter((key) => !availableKeys.size || availableKeys.has(key));
  appliedStudentKeys = availableStudents.length && uniqueKeys.length === availableStudents.length ? null : uniqueKeys;
  return getAppliedCoachBookingStudentKeys();
}

export function clearAppliedCoachBookingStudentKeys() {
  appliedStudentKeys = null;
  return getAppliedCoachBookingStudentKeys();
}

