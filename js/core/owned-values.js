// Owner-local trust: freezing an external object is never sufficient. JSON input
// is detached/canonicalized; only values constructed here may be shared later.
export function createOwnedValues() {
  const trusted = new WeakSet();
  const omitted = Symbol('omitted');
  function own(input) {
    const ancestors = new WeakSet();
    function visit(value, key, inArray = false) {
      if (value && typeof value === 'object' && trusted.has(value)) return value;
      if (value && typeof value === 'object' && typeof value.toJSON === 'function') value = value.toJSON(key);
      if (typeof value === 'bigint') throw new TypeError('BigInt is not JSON data');
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return inArray ? null : omitted;
      if (typeof value === 'number') return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : null;
      if (value === null || typeof value !== 'object') return value;
      const tag = Object.prototype.toString.call(value);
      if (['[object Number]', '[object String]', '[object Boolean]'].includes(tag)) return visit(value.valueOf(), key, inArray);
      if (ancestors.has(value)) throw new TypeError('Circular JSON data');
      ancestors.add(value);
      const result = Array.isArray(value) ? Array.from({ length: value.length }, (_, index) => visit(value[index], String(index), true))
        : Object.fromEntries(Object.keys(value).flatMap(name => {
          const item = visit(value[name], name);
          return item === omitted ? [] : [[name, item]];
        }));
      ancestors.delete(value);
      Object.freeze(result);
      trusted.add(result);
      return result;
    }
    const result = visit(input, '');
    return result === omitted ? undefined : result;
  }
  return Object.freeze({ own });
}

// The instance is private to state.js. Commands submit explicit field replacements;
// no proxy, write observation, callbacks, or public patch capability exists.
export function createOwner(initial, businessFields) {
  const { own } = createOwnedValues();
  let values = own(initial);
  const versions = new Map();
  const business = new Set(businessFields);
  let revision = 0;
  return Object.freeze({
    own,
    values: () => values,
    snapshot: field => values[field],
    snapshotValue: own,
    version: field => versions.get(field) || 0,
    revision: () => revision,
    commit(fields) {
      const next = {};
      for (const [field, input] of Object.entries(fields)) {
        if (!Object.hasOwn(values, field)) throw new TypeError(`Unknown owner field: ${field}`);
        const value = own(input);
        if (value === values[field]) continue;
        next[field] = value;
      }
      if (Object.keys(next).length) {
        const candidate = own({ ...values, ...next });
        for (const field of Object.keys(next)) {
          versions.set(field, (versions.get(field) || 0) + 1);
          if (business.has(field)) revision++;
        }
        values = candidate;
      }
      return values;
    },
  });
}
