import { readFileSync } from 'node:fs';

// JSON fixtures preserve undefined object fields and NaN from legacy rule outputs.
// No baseline implementation or repository history is needed by default tests.
function decode(value) {
  if (value?.__fixtureValue === 'undefined') return undefined;
  if (value?.__fixtureValue === 'NaN') return NaN;
  if (Array.isArray(value)) return Object.freeze(value.map(decode));
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)])));
  }
  return value;
}
export function readExpected(url) {
  return decode(JSON.parse(readFileSync(url, 'utf8')).expected);
}

// Approved additive config migration only. Original frozen fixtures remain intact;
// every expected config gains exactly zero, so any nonzero scheduling difference
// still fails. No generated intervals, IDs, reasons or algorithm outputs change.
export function withOnlinePreparationDefault(value) {
  if (Array.isArray(value)) return value.map(withOnlinePreparationDefault);
  if (value && typeof value === 'object') {
    const result = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withOnlinePreparationDefault(item)]));
    if (Array.isArray(value.workDays) && Array.isArray(value.locations) && Array.isArray(value.travelRules) && Object.hasOwn(value, 'sameRinkGap') && !Object.hasOwn(value, 'onlinePreparationMinutes')) result.onlinePreparationMinutes = 0;
    return result;
  }
  return value;
}
