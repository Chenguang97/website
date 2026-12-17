import { createControlScope } from '../../ui/control-lifecycle.js';
import { positionViewportLayer } from '../../ui/anchored-position.js';

const owners = new WeakMap();
// Presentation only: one visible explanation, never changes radio selection.
export function initializeArrangementTooltips(root) {
  if (!root) return null;
  if (owners.has(root)) return owners.get(root);
  const document = root.ownerDocument, view = document.defaultView, scope = createControlScope();
  const entries = [...root.querySelectorAll('label')].map(label => ({
    label, input: label.querySelector('input[type="radio"]'), tip: label.querySelector('[role="tooltip"]'),
  })).filter(entry => entry.input && entry.tip);
  const original = entries.map(({ tip }) => ({ tip, hidden: tip.hidden, style: tip.getAttribute('style') }));
  // A pointer press inside the group dismisses explanations until the pointer
  // leaves the group: re-rendering after a mode switch can shift layout and
  // fire hover events under a still cursor, which must not revive a tooltip.
  let keyboard = true, destroyed = false, pressed = false;
  const entryFor = node => entries.find(({ label }) => node && label.contains(node));
  const close = () => { entries.forEach(({ tip }) => { tip.hidden = true; }); };
  const show = entry => {
    if (destroyed || !entry) return close();
    close(); entry.tip.hidden = false;
    positionViewportLayer({ anchor: entry.label, panel: entry.tip, gap: 6 });
  };
  close();
  scope.listen(document, 'keydown', event => {
    if (event.key === 'Escape') { close(); return; }
    if (!['Shift', 'Alt', 'Control', 'Meta'].includes(event.key)) keyboard = true;
  }, true);
  scope.listen(document, 'pointerdown', event => { keyboard = false; pressed = root.contains(event.target); close(); }, true);
  scope.listen(document, 'pointerover', event => {
    if (event.pointerType === 'touch') return close();
    keyboard = false;
    const entry = entryFor(event.target);
    if (!entry || pressed) return close();
    if (!entry.label.contains(event.relatedTarget)) show(entry);
  });
  scope.listen(root, 'pointerout', event => {
    if (!root.contains(event.relatedTarget)) pressed = false;
    const entry = entryFor(event.target);
    if (entry && !entry.label.contains(event.relatedTarget)) close();
  });
  scope.listen(document, 'focusin', event => {
    const entry = entryFor(event.target);
    if (keyboard && entry) show(entry); else close();
  });
  scope.listen(root, 'focusout', event => {
    if (entryFor(event.target) !== entryFor(event.relatedTarget)) close();
  });
  scope.listen(root, 'change', close);
  scope.listen(document, 'click', close);
  scope.listen(document, 'scroll', close, true);
  scope.listen(view, 'resize', close);
  scope.listen(view, 'blur', close);
  scope.listen(document, 'visibilitychange', close);
  const controller = {
    close() { if (!destroyed) close(); },
    destroy() {
      if (destroyed) return;
      destroyed = true; scope.destroy(); close();
      original.forEach(({ tip, hidden, style }) => {
        tip.hidden = hidden;
        if (style === null) tip.removeAttribute('style'); else tip.setAttribute('style', style);
      });
      owners.delete(root);
    },
  };
  owners.set(root, controller);
  return controller;
}
