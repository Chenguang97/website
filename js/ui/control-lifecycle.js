// A control owns every resource registered here, including child controllers.
export function createControlScope() {
  let disposed = false;
  const cleanups = [];
  return {
    add(cleanup) { if (disposed) cleanup(); else cleanups.push(cleanup); return cleanup; },
    listen(target, type, listener, options) {
      target.addEventListener(type, listener, options);
      this.add(() => target.removeEventListener(type, listener, options));
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    },
  };
}
