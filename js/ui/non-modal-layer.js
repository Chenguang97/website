import { createControlScope } from './control-lifecycle.js';

// One event owner per document. Only open layers participate in dismissal.
const hubs = new WeakMap();
function createHub(document) {
  const scope = createControlScope(), registered = new Set(), stack = [];
  const contains = (layer, target) => Boolean(target && (layer.element.contains(target) || layer.anchors.some(anchor => anchor.contains(target))));
  const inBranch = (layer, target) => contains(layer, target) || stack.some(child => child.parent === layer && inBranch(child, target));
  const reverse = () => [...stack].reverse();
  scope.listen(document, 'click', event => {
    // Snapshot in capture, before target handlers. A failed action may open a
    // correction layer during this click; it must survive this same event.
    for (const layer of reverse()) if (layer.isOpen && !inBranch(layer, event.target)) {
      const focused = document.activeElement;
      layer.close({ restoreFocus: layer.restoreOnOutside && (focused === document.body || inBranch(layer, focused)), reason: 'outside' });
    }
  }, true);
  scope.listen(document, 'focusin', event => {
    // Use the actual destination, never transient activeElement during focusout.
    for (const layer of reverse()) if (layer.isOpen && !inBranch(layer, event.target)) layer.close({ restoreFocus: false, reason: 'focus' });
  });
  scope.listen(document, 'keydown', event => {
    const top = stack.at(-1);
    if (top && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault(); event.stopPropagation();
      top.close({ reason: 'escape' });
    }
  }, true);
  const position = () => { for (const layer of [...stack]) layer.position?.(); };
  scope.listen(document.defaultView, 'resize', position);
  scope.listen(document, 'scroll', position, true);
  return {
    register(layer) { registered.add(layer); },
    activate(layer, explicitParent) {
      if (layer.group) for (const other of reverse()) if (other !== layer && other.group === layer.group) other.close({ restoreFocus: false, reason: 'replace' });
      layer.parent = (explicitParent?.isOpen ? explicitParent : null) || reverse().find(other => layer.anchors.some(anchor => inBranch(other, anchor))) || null;
      stack.push(layer);
    },
    deactivate(layer) {
      for (const child of reverse()) if (child.parent === layer) child.close({ restoreFocus: false, reason: 'parent-close' });
      const index = stack.indexOf(layer); if (index >= 0) stack.splice(index, 1);
      layer.parent = null;
    },
    unregister(layer) {
      registered.delete(layer);
      if (!registered.size) { scope.destroy(); hubs.delete(document); }
    },
  };
}

// Non-modal only: presentation and business values belong to each control.
export function createNonModalLayer({ element, anchors = [], parent = null, group = null, restoreFocusTo = anchors[0], restoreOnOutside = false, onOpen = () => {}, onClose = () => {}, position }) {
  const document = element.ownerDocument;
  let hub = hubs.get(document);
  if (!hub) { hub = createHub(document); hubs.set(document, hub); }
  let destroyed = false, isOpen = false;
  const layer = {
    element, anchors, group, restoreOnOutside, position, parent: null,
    get isOpen() { return isOpen; },
    open() {
      if (destroyed || isOpen) return false;
      isOpen = true; hub.activate(layer, parent);
      try { onOpen(); position?.(); }
      catch (error) { layer.close({ restoreFocus: false, reason: 'open-failed' }); throw error; }
      return true;
    },
    close({ restoreFocus = true, reason = 'close' } = {}) {
      if (!isOpen) return;
      isOpen = false; hub.deactivate(layer);
      onClose(reason);
      if (restoreFocus && restoreFocusTo?.isConnected) restoreFocusTo.focus();
    },
    destroy() {
      if (destroyed) return;
      layer.close({ restoreFocus: false, reason: 'destroy' });
      destroyed = true; hub.unregister(layer);
    },
  };
  hub.register(layer);
  return layer;
}
