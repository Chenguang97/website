// Match legacy JSON-signature membership (not multiset subtraction): preserve
// duplicate records, insertion/key order, unknown fields, and output iteration.
export function differentRecords(draft, saved) {
  const draftSignatures = draft.map(item => JSON.stringify(item));
  const savedSignatures = saved.map(item => JSON.stringify(item));
  const draftSet = new Set(draftSignatures);
  const savedSet = new Set(savedSignatures);
  return [
    ...draft.filter((_item, index) => !savedSet.has(draftSignatures[index])),
    ...saved.filter((_item, index) => !draftSet.has(savedSignatures[index])),
  ];
}
