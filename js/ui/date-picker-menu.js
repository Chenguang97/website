import { createControlScope } from './control-lifecycle.js';
import { createNonModalLayer } from './non-modal-layer.js';

// A select-only combobox. Browsing is local; only confirmation changes the view.
export function createDatePickerMenu({ trigger, onSelect }) {
  const document = trigger.ownerDocument, scope = createControlScope();
  const wrapper = document.createElement('div'), list = document.createElement('div');
  wrapper.className = 'coach-date-menu';
  trigger.replaceWith(wrapper); wrapper.append(trigger, list);
  list.className = 'coach-date-menu-list'; list.id = `${trigger.id}List`;
  list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', trigger.getAttribute('aria-label'));
  list.hidden = true;
  trigger.classList.add('coach-date-menu-trigger');
  trigger.setAttribute('role', 'combobox'); trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-controls', list.id); trigger.setAttribute('aria-expanded', 'false');
  let items = [], selected, active = -1;
  const enabled = () => items.map((item, index) => item.disabled ? -1 : index).filter(index => index >= 0);
  function highlight(index, { scroll = true } = {}) {
    active = index;
    for (const [i, option] of [...list.children].entries()) option.classList.toggle('is-active', i === active);
    const option = list.children[active];
    if (!option) { trigger.removeAttribute('aria-activedescendant'); return; }
    trigger.setAttribute('aria-activedescendant', option.id);
    // Scroll only this list, never the page/calendar or the user's viewport.
    if (scroll) list.scrollTop = Math.max(0, option.offsetTop - (list.clientHeight - option.offsetHeight) / 2);
  }
  const layer = createNonModalLayer({
    element: list, anchors: [trigger], group: 'date-picker-menu', restoreFocusTo: trigger,
    onOpen() {
      list.hidden = false; list.classList.remove('is-keyboard'); trigger.setAttribute('aria-expanded', 'true');
      highlight(items.findIndex(item => item.value === selected && !item.disabled));
      if (active < 0) highlight(enabled()[0] ?? -1);
    },
    onClose() { list.hidden = true; trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-activedescendant'); },
    position() {
      const rect = trigger.getBoundingClientRect(), viewport = document.defaultView.innerHeight;
      const below = viewport - rect.bottom - 16, above = rect.top - 16;
      const upward = below < 220 && above > below;
      list.style.left = `${Math.max(8, Math.min(rect.left, document.defaultView.innerWidth - rect.width - 8))}px`;
      list.style.width = `${rect.width}px`;
      list.style.bottom = upward ? `${viewport - rect.top + 6}px` : 'auto';
      list.style.top = upward ? 'auto' : `${rect.bottom + 6}px`;
      list.style.maxHeight = `${Math.max(44, Math.min(264, upward ? above : below))}px`;
      if (layer.isOpen) highlight(active);
    },
  });
  function open() { if (!trigger.disabled) { layer.open(); trigger.focus(); } }
  function confirm(index) {
    const item = items[index];
    if (!item || item.disabled) return;
    layer.close(); onSelect(item.value);
  }
  scope.listen(trigger, 'click', () => layer.isOpen ? layer.close() : open());
  scope.listen(trigger, 'keydown', event => {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageDown', 'PageUp', 'Enter', ' '];
    if (!keys.includes(event.key) || trigger.disabled) return;
    event.preventDefault();
    if (!layer.isOpen) { open(); return; }
    if (event.key === 'Enter' || event.key === ' ') { confirm(active); return; }
    const indexes = enabled(), current = Math.max(0, indexes.indexOf(active));
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 6, PageUp: -6 }[event.key];
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? indexes.length - 1 : Math.max(0, Math.min(indexes.length - 1, current + step));
    list.classList.add('is-keyboard'); highlight(indexes[next] ?? -1);
  });
  // The pointer owns the single visible highlight; keyboard browsing resumes from the hovered row.
  scope.listen(list, 'pointermove', event => {
    list.classList.remove('is-keyboard');
    const option = event.target.closest?.('[role="option"]');
    if (option && list.contains(option) && option.getAttribute('aria-disabled') !== 'true' && Number(option.dataset.index) !== active) highlight(Number(option.dataset.index), { scroll: false });
  });
  // Keep focus on the combobox so aria-activedescendant owns keyboard navigation.
  scope.listen(list, 'mousedown', event => event.preventDefault());
  scope.listen(list, 'click', event => {
    const option = event.target.closest('[role="option"]');
    if (option && list.contains(option)) confirm(Number(option.dataset.index));
  });
  return {
    render(nextItems, value) {
      layer.close({ restoreFocus: false });
      items = nextItems; selected = value;
      trigger.textContent = items.find(item => item.value === value)?.label ?? '';
      trigger.disabled = !enabled().length;
      list.replaceChildren(...items.map((item, index) => {
        const option = document.createElement('div'); option.id = `${list.id}-${index}`;
        option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(item.value === selected));
        option.setAttribute('aria-disabled', String(Boolean(item.disabled)));
        option.dataset.value = String(item.value); option.dataset.index = String(index);
        option.textContent = item.label; return option;
      }));
    },
    close() { layer.close({ restoreFocus: false }); },
    destroy() { layer.destroy(); scope.destroy(); wrapper.replaceWith(trigger); },
  };
}
