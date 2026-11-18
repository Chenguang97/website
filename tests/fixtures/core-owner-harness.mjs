import vm from 'node:vm';
import { build } from "./owner-build.mjs";

const contents = `
  export * from './js/core/state.js';
  export * from './js/core/scheduling-rules.js';
  export * from './js/core/bookings.js';
  export * from './js/core/availability-operations.js';
`;
const code = (await build({ stdin: { contents, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', globalName: 'api' })).outputFiles[0].text;
export const slotKey = 'ice-skating-coach-booking-slots-v12';
export const plain = value => JSON.parse(JSON.stringify(value));
export function createOwnerApp(seed = []) {
  const stored = new Map([[slotKey, '[]'], ...seed]);
  const failures = new Set();
  let bulkSerializations = 0;
  const calls = [];
  const Clock = class extends Date {
    constructor(...args) { super(...(args.length ? args : ['2035-01-01T09:15:01Z'])); }
    static now() { return new Date('2035-01-01T09:15:01Z').getTime(); }
  };
  const context = vm.createContext({ Date: Clock, URL, URLSearchParams,
    JSON: { parse: JSON.parse, stringify(value, ...args) {
      const largeArray = item => Array.isArray(item) && item.length >= 18000;
      if (largeArray(value) || value && ['slots', 'publishedSlots', 'base'].some(key => largeArray(value[key]))) bulkSerializations++;
      return JSON.stringify(value, ...args);
    } },
    console: { warn() {}, error() {} },
    localStorage: {
      getItem: key => stored.get(key) ?? null,
      setItem(key, value) {
        calls.push(key);
        if (failures.has(key)) throw new Error(`Storage unavailable: ${key}`);
        stored.set(key, value);
      },
      removeItem: key => stored.delete(key),
    },
  });
  vm.runInContext(code, context);
  return { api: context.api, stored, failures, calls, bulkSerializations: () => bulkSerializations };
}
