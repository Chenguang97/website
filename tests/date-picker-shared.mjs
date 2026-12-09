import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDatePicker, createDatePickerTemplate } from '../js/ui/date-picker.js';
import { createNonModalLayer } from '../js/ui/non-modal-layer.js';

const markup = '<button id="first" aria-expanded="false">First date</button><div id="firstPanel" hidden><span>Original first</span></div><button id="second">Second date</button><div id="secondPanel" hidden><span>Original second</span></div><button id="outside">Outside</button>';
const dom = new JSDOM(markup, { pretendToBeVisual: true }), other = new JSDOM(markup, { pretendToBeVisual: true });
const d = dom.window.document, foreign = other.window.document;
const instances = [];
try {
  const template = createDatePickerTemplate(d), fresh = createDatePickerTemplate(d), foreignTemplate = createDatePickerTemplate(foreign);
  assert.equal(template.tagName, 'TEMPLATE'); assert.equal(template.ownerDocument, d); assert.equal(template.isConnected, false);
  assert.notEqual(template, fresh); assert.notEqual(template.content, fresh.content);
  assert.equal(template.innerHTML, foreignTemplate.innerHTML, 'the same single factory supplies all documents');
  assert.equal(template.content.querySelector('select'), null);
  assert.equal(template.content.querySelector('[id]'), null, 'factory has no role-owned/static DOM ids');
  assert.equal(template.content.querySelectorAll('[data-date-action]').length, 2);
  assert.equal(template.content.querySelectorAll('.coach-date-picker-weekdays > span').length, 7);
  template.content.querySelector('[data-date-month]').textContent = 'caller-owned template';
  assert.equal(fresh.content.querySelector('[data-date-month]').textContent, '', 'factory returns independent content');
  const original = new Map([...d.querySelectorAll('[id$="Panel"]')].map(panel => [panel, panel.innerHTML]));
  let value = '2035-12-31'; const submitted = [];
  const options = {
    getValue: () => value, getMin: () => '2035-12-29', getMax: () => '2036-01-04', confirmSelection: true,
    onSelect(date) { submitted.push(date); value = date; },
  };
  const firstTrigger = d.getElementById('first'), firstPanel = d.getElementById('firstPanel');
  const first = createDatePicker({ ...options, trigger: firstTrigger, popover: firstPanel, idPrefix: 'first' }); instances.push(first);
  const second = createDatePicker({ ...options, trigger: d.getElementById('second'), popover: d.getElementById('secondPanel'), idPrefix: 'second', template: fresh }); instances.push(second);
  first.open();
  assert.equal(firstPanel.querySelector('[data-date-month]').id, 'firstMonth');
  assert.equal(firstPanel.querySelectorAll('[data-date]').length, 42);
  assert.equal(firstPanel.querySelector('[data-date="2035-12-28"]').disabled, true);
  firstPanel.querySelector('[data-date-action="next-month"]').click();
  firstPanel.querySelector('[data-date="2036-01-04"]').click();
  assert.deepEqual(submitted, []); assert.equal(value, '2035-12-31', 'temporary cross-year date is not applied');
  firstPanel.querySelector('[data-date-action="cancel"]').click();
  first.open(); assert.equal(firstPanel.querySelector('[data-date][aria-selected="true"]').dataset.date, value);
  const month = firstPanel.querySelector('[data-date-month]'); month.click();
  second.open(); assert(!first.isOpen, 'all callers share one active calendar group');
  assert.equal(month.getAttribute('aria-expanded'), 'false', 'replacement closes first caller nested menu');
  assert(second.isOpen); assert.equal(d.getElementById('secondPanel').querySelector('[data-date-month]').id, 'secondMonth');
  assert.equal(fresh.content.querySelector('[data-date-grid]').children.length, 0, 'rendering never mutates supplied template');
  second.close(); first.open();
  firstPanel.querySelector('[data-date-action="next-month"]').click();
  firstPanel.querySelector('[data-date="2036-01-03"]').click();
  firstPanel.querySelector('[data-date-action="confirm"]').click();
  assert.deepEqual(submitted, ['2036-01-03']); assert.equal(d.activeElement, firstTrigger);
  // No global document is installed: the default factory belongs to each panel.
  const remote = createDatePicker({ ...options, trigger: foreign.getElementById('first'), popover: foreign.getElementById('firstPanel'), idPrefix: 'remote' }); instances.push(remote);
  remote.open(); first.open(); assert(remote.isOpen && first.isOpen, 'separate documents do not replace one another');
  assert.equal(foreign.querySelector('[data-date-grid]').ownerDocument, foreign);
  const replacement = createDatePicker({ ...options, trigger: firstTrigger, popover: firstPanel, idPrefix: 'replacement' }); instances.push(replacement);
  first.open(); assert(!first.isOpen, 'old controller cannot reopen after owner replacement');
  replacement.open(); assert(replacement.isOpen);
  replacement.destroy(); replacement.destroy(); replacement.open(); assert(!replacement.isOpen);
  second.destroy(); remote.destroy();
  for (const [panel, html] of original) assert.equal(panel.innerHTML, html, 'destroy restores each caller original DOM');
  assert.equal(firstTrigger.getAttribute('aria-expanded'), 'false');
  assert.equal(d.getElementById('second').hasAttribute('aria-expanded'), false);
  assert.equal(d.querySelector('.coach-date-menu-list'), null);
  assert.equal(foreign.querySelector('.coach-date-menu-list'), null);
  // Optional UI lifecycle ports must not introduce extra event owners or writes.
  d.querySelector(':focus-visible');
  const resources = [];
  for (const [target, types] of [[d, ['click', 'focusin', 'keydown', 'scroll']], [dom.window, ['resize']]]) {
    const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
    const listeners = new Map(types.map(type => [type, new Set()])); resources.push(listeners);
    target.addEventListener = (type, handler, settings) => { listeners.get(type)?.add(handler); add(type, handler, settings); };
    target.removeEventListener = (type, handler, settings) => { listeners.get(type)?.delete(handler); remove(type, handler, settings); };
  }
  const log = [], outside = d.getElementById('outside');
  const callbackOptions = { ...options, trigger: firstTrigger, popover: firstPanel, idPrefix: 'callbacks',
    onDraftChange(date) {
      assert.equal(firstPanel.querySelector('[data-date][aria-selected="true"]').dataset.date, date, 'draft is reported after successful presentation');
      log.push(['draft', date]);
    },
    onSelect(date) { log.push(['select', date]); value = date; },
    onClose(reason) { assert(firstPanel.hidden); assert.equal(firstTrigger.getAttribute('aria-expanded'), 'false'); log.push(['close', reason]); },
  };
  const callbacks = createDatePicker(callbackOptions); instances.push(callbacks);
  const escape = () => d.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  callbacks.open();
  firstPanel.querySelector('[data-date-month]').click(); escape();
  assert(callbacks.isOpen); assert.deepEqual(log, [], 'nested menu Escape is not a date-picker close or draft');
  firstPanel.querySelector('[data-date="2036-01-05"]').click(); assert.deepEqual(log, [], 'disabled date never reports a draft');
  firstPanel.querySelector('[data-date="2036-01-02"]').click();
  assert.deepEqual(log, [['draft', '2036-01-02']]); assert.equal(value, '2036-01-03');
  firstPanel.querySelector('[data-date-action="cancel"]').click();
  assert.deepEqual(log.at(-1), ['close', 'cancel']); assert.equal(value, '2036-01-03');
  callbacks.open(); firstPanel.querySelector('[data-date="2036-01-04"]').click();
  firstPanel.querySelector('[data-date-action="confirm"]').click();
  assert.deepEqual(log.slice(-3), [['draft', '2036-01-04'], ['select', '2036-01-04'], ['close', 'confirm']], 'business callback precedes confirm close, without duplicate draft');
  callbacks.open(); escape(); assert.deepEqual(log.at(-1), ['close', 'escape']);
  callbacks.open(); outside.click(); assert.deepEqual(log.at(-1), ['close', 'outside']);
  callbacks.open(); outside.focus(); assert.deepEqual(log.at(-1), ['close', 'focus']);
  callbacks.open(); callbacks.close(); assert.deepEqual(log.at(-1), ['close', 'close']);
  callbacks.open(); callbacks.close({ reason: 'refresh', restoreFocus: false }); assert.deepEqual(log.at(-1), ['close', 'refresh']);
  const parent = createNonModalLayer({ element: d.body });
  parent.open(); callbacks.open(); parent.close({ restoreFocus: false });
  assert.deepEqual(log.at(-1), ['close', 'parent-close']); parent.destroy();
  const otherCaller = createDatePicker({ ...options, trigger: d.getElementById('second'), popover: d.getElementById('secondPanel'), idPrefix: 'otherCaller' }); instances.push(otherCaller);
  callbacks.open();
  otherCaller.open(); assert.deepEqual(log.at(-1), ['close', 'replace']); otherCaller.destroy();
  callbacks.open(); callbacks.destroy(); assert.deepEqual(log.at(-1), ['close', 'destroy']);
  const length = log.length; callbacks.destroy(); callbacks.close(); assert.equal(log.length, length, 'already closed/destroyed emits no duplicate close');
  for (const listeners of resources) for (const handlers of listeners.values()) assert.equal(handlers.size, 0, 'lifecycle ports retain listener cleanup symmetry');
  let remounted;
  const reentrant = createDatePicker({ ...callbackOptions, onClose(reason) {
    assert.equal(reason, 'destroy'); assert.equal(firstPanel.innerHTML, original.get(firstPanel), 'destroy notification occurs after full DOM cleanup');
    for (const listeners of resources) for (const handlers of listeners.values()) assert.equal(handlers.size, 0);
    remounted = createDatePicker({ ...options, trigger: firstTrigger, popover: firstPanel, idPrefix: 'remounted' }); instances.push(remounted);
  } }); instances.push(reentrant);
  reentrant.open(); reentrant.destroy(); remounted.open(); assert(remounted.isOpen, 'close callback can safely mount the next owner');
  remounted.destroy();
  for (const listeners of resources) for (const handlers of listeners.values()) assert.equal(handlers.size, 0);
  const immediateLog = [];
  const immediate = createDatePicker({ ...callbackOptions, confirmSelection: false,
    onDraftChange() { throw Error('immediate mode has no temporary draft phase'); },
    onSelect(date) { immediateLog.push(['select', date]); },
    onClose(reason) { immediateLog.push(['close', reason]); },
  }); instances.push(immediate);
  immediate.open(); firstPanel.querySelector('[data-date="2036-01-02"]').click();
  assert.deepEqual(immediateLog, [['select', '2036-01-02'], ['close', 'confirm']]);
  immediate.destroy();
  for (const listeners of resources) for (const handlers of listeners.values()) assert.equal(handlers.size, 0);
  console.log('Shared date picker PASS: independent role-neutral factory, optional/explicit template, actual cross-year min/max and confirm/cancel, same-document active ownership and nested cleanup, cross-document default factory, no global document, replacement/destroy restore original DOM/ARIA. Optional draft and close-reason ports, confirm ordering and reentrant teardown resource symmetry PASS. Student app composition is a separate parent check.');
} finally { instances.forEach(instance => instance.destroy()); dom.window.close(); other.window.close(); }
