import { h, Fragment, renderInto, unmountFrom } from './react.js';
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
    renderInto(panel, h(TimeFields, { twelve, cycle }));
    const [hour, minute] = panel.querySelectorAll('input');
    const periodText = (hours) => new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true })
      .formatToParts(new Date(2020, 0, 1, hours)).find(part => part.type === 'dayPeriod')?.value || (hours < 12 ? 'AM' : 'PM');
    let period = null;
    if (twelve) {
      period = panel.querySelector('.time-picker-period');
      scope.listen(period, 'click', () => {
        period.value = period.value === '0' ? '1' : '0';
        period.textContent = periodText(period.value === '0' ? 1 : 13);
      });

    }
    const [hours, minutes] = (input.value || '09:00').split(':').map(Number);
    hour.value = String(twelve ? (hours % 12 || (cycle === 'h11' ? 0 : 12)) : hours);
    minute.value = String(minutes);
    if (period) { period.value = String(hours >= 12 ? 1 : 0); period.textContent = periodText(hours); }
    const error = panel.querySelector('.time-picker-error');
    for (const [index, apply] of [[0, false], [1, true]]) {
      const action = panel.querySelectorAll('.time-picker-actions button')[index];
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

    }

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
        unmountFrom(panel);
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

function TimeFields({ twelve, cycle }) {
  return h(Fragment, null,
    h('label', null, '时', h('input', { type: 'number', min: String(twelve ? (cycle === 'h11' ? 0 : 1) : 0), max: String(twelve ? (cycle === 'h11' ? 11 : 12) : 23), step: '1' })),
    h('label', null, '分', h('input', { type: 'number', min: '0', max: '59', step: '1' })),
    twelve ? h('button', { type: 'button', className: 'time-picker-period', value: '0', 'aria-label': '切换上午或下午' }) : null,
    h('p', { className: 'time-picker-error', role: 'status' }),
    h('div', { className: 'time-picker-actions' },
      h('button', { type: 'button', className: 'ghost-button' }, '取消'),
      h('button', { type: 'button', className: 'primary-button' }, '应用')));
}
