import { h, renderInto, unmountFrom } from './react.js';
import { createControlScope } from './control-lifecycle.js';
import { createTimePickerPanel } from './time-picker-panel.js';

// Root-scoped discovery/enhancement owner. Panels own their own interaction sessions.
const instances = new WeakMap();
export function initializeTimePickers(root = document) {
  if (instances.has(root)) return instances.get(root);
  const win = root.defaultView;
  if (!win?.matchMedia || !win.MutationObserver || !win.HTMLElement.prototype.showPopover) {
    const fallback = { open: () => false, close() {}, destroy() { if (instances.get(root) === fallback) instances.delete(root); } };
    instances.set(root, fallback); return fallback;
  }
  const scope = createControlScope(), desktop = win.matchMedia('(hover: hover) and (pointer: fine)');
  const records = new Map(), wrappers = new WeakMap();
  let sequence = 0, destroyed = false;
  const usable = record => !record.failed && desktop.matches && record.input.type === 'time' && !record.input.matches(':disabled') && !record.input.readOnly;
  function unmount(record) {
    record.picker.destroy();
    unmountFrom(record.button);
    for (const [name, value] of record.attributes) {
      // Release attributes owned by this enhancement; preserve external changes.
      const current = record.input.getAttribute(name);
      const owned = name === 'aria-controls' ? record.button.getAttribute(name) : name === 'aria-haspopup' ? 'dialog' : ['false', 'true'].includes(current) ? current : null;
      if (current !== owned) continue;
      if (value === null) record.input.removeAttribute(name); else record.input.setAttribute(name, value);
    }
    if (record.input.parentElement === record.wrapper) {
      if (record.wrapper.parentNode) record.wrapper.replaceWith(record.input);
      else record.input.remove();
    }
    else record.wrapper.remove();
    wrappers.delete(record.wrapper); records.delete(record.input);
  }
  function mount(input) {
    const wrapper = root.createElement('span'); wrapper.className = 'time-control';
    const button = root.createElement('button'); button.type = 'button'; button.className = 'time-control-button';
    button.setAttribute('aria-label', `${input.labels?.[0]?.textContent.trim() || input.getAttribute('aria-label') || '时间'}：选择时间`);
    button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `time-picker-${++sequence}`);
    renderInto(button, h('svg', { viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, h('circle', { cx: 12, cy: 12, r: 8 }), h('path', { d: 'M12 7v5l3 2' })));
    const attributes = ['aria-haspopup', 'aria-controls', 'aria-expanded'].map(name => [name, input.getAttribute(name)]);
    input.setAttribute('aria-haspopup', 'dialog'); input.setAttribute('aria-controls', button.getAttribute('aria-controls'));
    input.before(wrapper); wrapper.append(input, button);
    const record = { input, wrapper, button, attributes, failed: false };
    record.picker = createTimePickerPanel({ input, button, onFailure() {
      record.failed = true; wrapper.classList.remove('is-enhanced'); button.hidden = true;
    } });
    records.set(input, record); wrappers.set(wrapper, record);
  }
  function refresh() {
    if (destroyed) return;
    for (const record of [...records.values()]) if (!record.input.isConnected || record.input.parentElement !== record.wrapper) unmount(record);
    for (const input of root.querySelectorAll('input[type="time"]')) if (!records.has(input) && desktop.matches) mount(input);
    for (const record of records.values()) {
      const enabled = usable(record);
      record.wrapper.classList.toggle('is-enhanced', enabled);
      if (record.button.hidden === enabled) record.button.hidden = !enabled;
      if (!enabled) record.picker.close(false);
    }
  }
  function open(input, options) {
    const record = records.get(input);
    return !destroyed && record && usable(record) ? record.picker.open(options) : false;
  }
  scope.listen(root, 'click', event => {
    const record = records.get(event.target) || wrappers.get(event.target.closest?.('.time-control'));
    if (!record) return;
    if (record.button.contains(event.target)) { event.preventDefault(); open(record.input, { focusPicker: true }); }
    else if (event.target === record.input) open(record.input);
  });
  scope.listen(root, 'keydown', event => {
    if (event.key === 'ArrowDown' && event.altKey && records.has(event.target) && usable(records.get(event.target))) {
      event.preventDefault(); open(event.target, { focusPicker: true });
    }
  }, true);
  const observer = new win.MutationObserver(refresh);
  refresh();
  observer.observe(root.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'disabled', 'readonly'] });
  scope.add(() => observer.disconnect());
  scope.listen(desktop, 'change', refresh);
  // Preserve the current document-level native-dialog dismissal policy.
  // It is owned here, not imposed on calendar/range non-modal layers.
  for (const type of ['close', 'cancel']) scope.listen(root, type, () => controller.close(false), true);
  const controller = {
    open,
    close(restoreFocus = true) { for (const record of records.values()) record.picker.close(restoreFocus); },
    destroy() {
      if (destroyed) return;
      destroyed = true; scope.destroy();
      for (const record of [...records.values()]) unmount(record);
      if (instances.get(root) === controller) instances.delete(root);
    },
  };
  instances.set(root, controller);
  return controller;
}
