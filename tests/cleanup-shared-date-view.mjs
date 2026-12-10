import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDatePickerView } from '../js/ui/date-picker-view.js';
import { createDatePickerTemplate } from '../js/ui/date-picker.js';
import { createDatePickerModel } from '../js/ui/date-picker-model.js';

// Exercise presentation independently of the controller: empty, valid and newly
// out-of-range selections must project to the same native disabled state.
const dom = new JSDOM('<div id="panel"><span>caller content</span></div>');
const document = dom.window.document, popover = document.getElementById('panel');
const original = popover.firstChild;
let max = '2036-01-04';
const model = createDatePickerModel({ getValue: () => '', getMin: () => '2036-01-01', getMax: () => max });
try {
  for (let mount = 0; mount < 2; mount++) {
    const template = createDatePickerTemplate(document), originalTemplate = template.innerHTML;
    const view = createDatePickerView({ popover, template, idPrefix: `view${mount}`, confirmSelection: true });
    model.open(); view.render(model.snapshot());
    assert.equal(popover.querySelectorAll('.coach-date-confirm-actions').length, 1);
    const cancel = popover.querySelector('[data-date-action="cancel"]');
    const confirm = popover.querySelector('[data-date-action="confirm"]');
    assert.equal(cancel.type, 'button'); assert.equal(cancel.textContent, '取消');
    assert.equal(confirm.type, 'button'); assert.equal(confirm.textContent, '确认');
    assert.equal(confirm.disabled, true, 'empty selection cannot confirm');
    assert.equal(model.select('2036-01-03'), true); view.render(model.snapshot());
    assert.equal(confirm.disabled, false, 'valid temporary selection can confirm');
    max = '2036-01-02'; view.render(model.snapshot());
    assert.equal(confirm.disabled, true, 'changed bounds invalidate confirmation without submission');
    assert.equal(template.innerHTML, originalTemplate, 'caller template stays untouched');
    view.destroy(); view.destroy();
    assert.equal(popover.childNodes.length, 1); assert.equal(popover.firstChild, original, 'restore original node identity');
    max = '2036-01-04';
  }
  const template = createDatePickerTemplate(document);
  const immediate = createDatePickerView({ popover, template, idPrefix: 'immediate' });
  assert.equal(popover.querySelector('.coach-date-confirm-actions'), null, 'default mode has no confirmation row');
  immediate.destroy();
  // Explicit templates can already carry a confirm control; retain its projection.
  const custom = document.createElement('button'); custom.dataset.dateAction = 'confirm'; custom.type = 'button';
  template.content.append(custom);
  const supplied = createDatePickerView({ popover, template, idPrefix: 'supplied' });
  model.open(); supplied.render(model.snapshot());
  assert.equal(popover.querySelector('[data-date-action="confirm"]').disabled, true);
  supplied.destroy();
  console.log('cleanup-shared-date-view PASS: confirmation projection, dynamic bounds, immediate/custom template, remount and node identity restoration');
} finally { dom.window.close(); }
