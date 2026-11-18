import { build as esbuild } from 'esbuild';
import { readFile } from 'node:fs/promises';

// Explicit fixture access exists only in test bundles. Production never exports
// mutable state, generic replacement commands, or history setup capabilities.
const fixtureSource = `
// Test-bundle-only capture exports used by the frozen smoke bridge.
export { captureAvailabilitySnapshot, recordAvailabilityUndo };
export const fixture = Object.freeze({
  inspect: () => state,
  availabilityLesson: getAvailabilityLesson,
  captureAvailability: captureAvailabilitySnapshot,
  restoreAvailability: restoreAvailabilityDraft,
  recordAvailability: recordAvailabilityUndo,
  removeBlock: removeAvailabilityBlock,
  addLock: addAvailabilityLock,
  restoreProfile: restoreCoachProfileDraft,
  isAvailabilityDirty: () => readAvailabilityChanges().dirty,
  installDraftSlots(value) { installDraftSlots(value); refreshAvailabilityChangeSet(); },
  installDraftPlanning(value) { commit({ scheduling: value }); availabilityModel = null; refreshAvailabilityChangeSet(); },
  installDraftBlocked(value) { commit({ blockedExceptions: value }); refreshAvailabilityChangeSet(); },
  installRequests(value) { commit({ bookingRequests: value }); },
  installProfiles(value) { commit({ coachProfiles: value }); },
  installProfileDraft(value) { return replaceCoachProfileDraft(currentCoachId, value); },
  recordHistory: pushHistory,
  inspectHistory(type, options = { peek: true }) { return takeHistory(type, options); },
  clearHistory,
  configureHistoryLimit(value) { commit({ undoStackLimit: value }); },
});
`;
export const ownerFixturePlugin = {
  name: 'explicit-test-owner-fixtures',
  setup(api) {
    api.onLoad({ filter: /[/\\]js[/\\]core[/\\]state\.js$/ }, async args => ({
      contents: await readFile(args.path, 'utf8') + fixtureSource, loader: 'js',
    }));
  },
};
export function build(options) {
  return esbuild({ ...options, plugins: [...(options.plugins || []), ownerFixturePlugin] });
}
