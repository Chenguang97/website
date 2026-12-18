import { createRoot, flushSync } from './react-runtime.generated.js';
export * from './react-runtime.generated.js';

// Existing controllers synchronously measure the rendered calendar, focus fields,
// and restore scroll. Each independently updated element owns exactly one root.
const roots = new WeakMap();
export function renderInto(container, element) {
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  flushSync(() => root.render(element));
}
export function unmountFrom(container) {
  const root = roots.get(container);
  if (!root) return;
  roots.delete(container);
  root.unmount();
}
