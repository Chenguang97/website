import assert from 'node:assert/strict';
import { createOwnedValues, createOwner } from '../js/core/owned-values.js';

const { own } = createOwnedValues();
const input = { z: undefined, a: NaN, b: [undefined, Infinity, , -0], c: { b: 2, a: 1 }, unknown: new Map([['mutable', 1]]) };
const value = own(input);
assert.equal(JSON.stringify(value), JSON.stringify(input));
assert.deepEqual(Object.keys(value), ['a', 'b', 'c', 'unknown']);
assert.deepEqual(value.unknown, {});
assert(Object.isFrozen(value.b) && Object.isFrozen(value.c) && Object.isFrozen(value.unknown));
input.c.a = 900;
assert.equal(value.c.a, 1);
assert.strictEqual(own(value), value);
const external = Object.freeze({ nested: { keep: ['old'] } });
const detached = own(external);
external.nested.keep.push('new');
assert.deepEqual(detached.nested.keep, ['old']);
assert.notStrictEqual(detached, external);
const otherOwner = createOwnedValues().own(value);
assert.notStrictEqual(otherOwner, value, 'Trust never crosses owner instances');
const cyclic = {}; cyclic.self = cyclic;
assert.throws(() => own(cyclic), TypeError);
assert.throws(() => own({ invalid: 1n }), TypeError);
const serializable = { toJSON(key) { return { key, values: [new Number(3), new String('text'), new Boolean(false)] }; } };
assert.equal(JSON.stringify(own({ serializable })), JSON.stringify({ serializable }));
const owner = createOwner({ source: value, feedback: false }, ['source']);
const initial = owner.values(), revision = owner.revision();
assert.strictEqual(owner.snapshot('source'), initial.source);
assert.throws(() => owner.commit({ source: { changed: true }, feedback: cyclic }), TypeError);
assert.strictEqual(owner.values(), initial);
assert.equal(owner.revision(), revision, 'Failed preparation never partially commits versions');
owner.commit({ feedback: true });
assert.equal(owner.revision(), revision);
assert.equal(owner.version('feedback'), 1);
owner.commit({ source: { changed: true } });
assert.equal(owner.revision(), revision + 1);
assert.equal(owner.version('source'), 1);
assert.throws(() => owner.commit({ unknownField: [] }), TypeError);
console.log('Owned values PASS: JSON canonical values/key order, Map conversion, untrusted shallow freezes, owner-local trust, deep immutable reads, atomic commit/version behavior.');

// Inspect the actual production bundle, without the fixture onLoad plugin.
const { build } = await import('esbuild');
const vm = await import('node:vm');
const bundle = await build({ entryPoints: ['js/core/state.js'], bundle: true, write: false, format: 'iife', globalName: 'publicApi' });
const sandbox = vm.createContext({ URL, URLSearchParams, console: { warn() {}, error() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
vm.runInContext(bundle.outputFiles[0].text, sandbox);
for (const forbidden of ['state', 'fixture', 'replaceSlots', 'replaceSchedulingData', 'replaceCoachProfiles', 'replaceBookingRequests', 'getProfile', 'getSavedProfile', 'ensureCoachProfileDraft', 'setCoachProfileDraft', 'saveProfiles', 'saveSlots', 'saveBookingRequests', 'recordUndoSnapshot', 'takeUndoSnapshot', 'clearOwnedUndoHistory', 'updateState']) {
  assert.equal(Object.hasOwn(sandbox.publicApi, forbidden), false, `Production leaks ${forbidden}`);
}
const publicRead = sandbox.publicApi.readScheduleState();
assert(Object.isFrozen(publicRead) && Object.isFrozen(publicRead.slots[0]) && Object.isFrozen(publicRead.coachProfiles));
assert.throws(() => { publicRead.slots[0].end = '24:00'; }, TypeError);
assert.equal(Object.hasOwn(sandbox, 'state'), false);
console.log('Production API PASS: no raw state, fixture, generic writer, boolean save or history mutation exports.');
