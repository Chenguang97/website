// Instrumentation must fail when a production anchor changes. Silently missing
// a test port, or repairing production behavior here, can hide a regression.
export function replaceFixtureSource(source, anchor, replacement, label) {
  const index = source.indexOf(anchor);
  if (!anchor || index < 0 || source.indexOf(anchor, index + anchor.length) >= 0) {
    throw new Error(`Expected exactly one fixture anchor: ${label}`);
  }
  return source.slice(0, index) + replacement + source.slice(index + anchor.length);
}
