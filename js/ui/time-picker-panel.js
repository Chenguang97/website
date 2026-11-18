import { createControlScope } from './control-lifecycle.js';
import { createNonModalLayer } from './non-modal-layer.js';
import { positionAnchoredLayer } from './anchored-position.js';

// One native input owns a lazily-created panel session. No discovery or state storage.
export function createTimePickerPanel({ input, button, onFailure }) {
  const root = input.ownerDocument, win = root.defaultView;
  const locale = win.navigator.languages?.[0] || win.navigator.language;
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  const twelve = cycle === 'h11' || cycle === 'h12';
  const pad = value => String(value).padStart(2, '0');
  let session = null, destroyed = false;
  const close = (restoreFocus = true) => session?.layer.close({ restoreFocus });
  function open({ focusPicker = false } = {}) {
    if (destroyed) return false;
    if (session) { if (focusPicker) session.hour.focus(); return true; }
    const scope = createControlScope();
    const panel = root.createElement('div');
    panel.className = 'time-picker-popover';
    panel.id = button.getAttribute('aria-controls');
    panel.setAttribute('popover', 'manual');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', button.getAttribute('aria-label'));
    function field(name, min, max) {
      const label = root.createElement('label'); label.textContent = name;
      const control = root.createElement('input'); control.type = 'number';
      control.min = String(min); control.max = String(max); control.step = '1';
      label.append(control); panel.append(label);
      return control;
    }
    const hour = field('时', twelve ? (cycle === 'h11' ? 0 : 1) : 0, twelve ? (cycle === 'h11' ? 11 : 12) : 23);
    const minute = field('分', 0, 59);
    const periodText = (hours) => new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true })
      .formatToParts(new Date(2020, 0, 1, hours)).find(part => part.type === 'dayPeriod')?.value || (hours < 12 ? 'AM' : 'PM');
    let period = null;
    if (twelve) {
      period = root.createElement('button'); period.type = 'button';
      period.className = 'time-picker-period'; period.value = '0';
      period.setAttribute('aria-label', '切换上午或下午');
      scope.listen(period, 'click', () => {
        period.value = period.value === '0' ? '1' : '0';
        period.textContent = periodText(period.value === '0' ? 1 : 13);
      });
      panel.append(period);
    }
    const [hours, minutes] = (input.value || '09:00').split(':').map(Number);
    hour.value = String(twelve ? (hours % 12 || (cycle === 'h11' ? 0 : 12)) : hours);
    minute.value = String(minutes);
    if (period) { period.value = String(hours >= 12 ? 1 : 0); period.textContent = periodText(hours); }
    const error = root.createElement('p');
    error.className = 'time-picker-error'; error.setAttribute('role', 'status');
    panel.append(error);
    const actions = root.createElement('div'); actions.className = 'time-picker-actions';
    for (const [name, apply] of [['取消', false], ['应用', true]]) {
      const action = root.createElement('button'); action.type = 'button'; action.textContent = name;
      action.className = apply ? 'primary-button' : 'ghost-button';
      scope.listen(action, 'click', () => {
        if (!apply) { close(); return; }
        if (!hour.value || !minute.value || !hour.checkValidity() || !minute.checkValidity()) { error.textContent = '请选择有效时间。'; return; }
        const h = twelve ? Number(hour.value) % 12 + Number(period.value) * 12 : Number(hour.value);
        const value = `${pad(h)}:${pad(minute.value)}`;
        const probe = input.cloneNode(); probe.value = value;
        if (!probe.validity.valid) { error.textContent = '请选择有效时间。'; return; }
        close();
        input.value = value;
        input.dispatchEvent(new win.Event('input', { bubbles: true }));
        input.dispatchEvent(new win.Event('change', { bubbles: true }));
      });
      actions.append(action);
    }
    panel.append(actions);
    const syncFromInput = () => {
      if (!input.value) return;
      const [h, m] = input.value.split(':').map(Number);
      hour.value = String(twelve ? (h % 12 || (cycle === 'h11' ? 0 : 12)) : h);
      minute.value = String(m);
      if (period) { period.value = String(h >= 12 ? 1 : 0); period.textContent = periodText(h); }
    };
    scope.listen(input, 'input', syncFromInput);
    const layer = createNonModalLayer({
      element: panel, anchors: [input, button], group: 'native-time-picker', restoreFocusTo: input,
      onOpen() {
        (input.closest('dialog') || root.body).append(panel);
        panel.showPopover();
        button.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-expanded', 'true');
      },
      onClose() {
        session = null; scope.destroy();
        // The hosting modal or UA may already have hidden the native popover.
        try { panel.hidePopover(); } catch { /* already detached/hidden */ }
        panel.remove();
        button.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-expanded', 'false');
        layer.destroy();
      },
      position: () => positionAnchoredLayer({ anchor: input, panel }),
    });
    session = { layer, hour };
    try { layer.open(); } catch { onFailure(); return false; }
    if (focusPicker) hour.focus();
    return true;
  }
  return {
    open, close,
    get isOpen() { return Boolean(session); },
    destroy() { if (destroyed) return; destroyed = true; close(false); },
  };
}
