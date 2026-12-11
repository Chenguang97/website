import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { initializeInputModality } from '../js/ui/input-modality.js';
import { createLiquidSwitchMotion } from '../js/ui/liquid-switch-motion.js';
import { liquidOutline } from '../js/ui/liquid-motion.js';

const documents = [new JSDOM('<html data-other="keep"><body></body></html>'), new JSDOM('<body></body>')];
const [main, foreign] = documents;
const saved = new Map(['document', 'window', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
const install = (name, value) => {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
};
const frames = () => {
  let time = 0, sequence = -1;
  const pending = new Map(), cancelled = [];
  return {
    pending, cancelled,
    now() {
      return time;
    },
    request(callback) {
      pending.set(++sequence, callback);
      return sequence;
    },
    cancel(id) {
      cancelled.push(id);
      pending.delete(id);
    },
    step(milliseconds) {
      time += milliseconds;
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach(callback => callback(time));
    },
  };
};
const mediaQuery = win => {
  const listeners = new Set();
  return {
    matches: false, listeners,
    addEventListener(type, callback) {
      assert.equal(type, 'change');
      listeners.add(callback);
    },
    removeEventListener(type, callback) {
      assert.equal(type, 'change');
      listeners.delete(callback);
    },
    emit() {
      [...listeners].forEach(callback => callback(new win.Event('change')));
    },
  };
};
function observeResources() {
  const active = new Set(), created = [];
  class Observer {
    constructor(callback) {
      this.callback = callback;
      this.disconnects = 0;
      created.push(this);
    }
    observe(root) {
      this.root = root;
      active.add(this);
    }
    disconnect() {
      this.disconnects++;
      active.delete(this);
    }
  }
  return { Observer, active, created };
}
function trackDocument(doc) {
  const rows = [], add = doc.addEventListener.bind(doc), remove = doc.removeEventListener.bind(doc);
  doc.addEventListener = (type, callback, options) => {
    if (['keydown', 'pointerdown'].includes(type)) rows.push({ type, callback, options });
    add(type, callback, options);
  };
  doc.removeEventListener = (type, callback, options) => {
    const index = rows.findIndex(row => row.type === type && row.callback === callback && row.options === options);
    if (index >= 0) rows.splice(index, 1);
    remove(type, callback, options);
  };
  return rows;
}
function fixture(doc, selected = 1) {
  const root = doc.createElement('div');
  root.className = 'unrelated-layout';
  root.innerHTML = '<button>first</button><button>second</button>';
  doc.body.append(root);
  const buttons = [...root.querySelectorAll('button')];
  buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === selected)));
  let measurements = 0;
  root.getBoundingClientRect = () => {
    measurements++;
    return { left: 20, width: 360, height: 88 };
  };
  buttons.forEach((button, index) => {
    button.getBoundingClientRect = () => ({ left: 30 + index * 180, width: 140, height: 68 });
  });
  return { root, buttons, measurements: () => measurements };
}
const options = { id: 'shared-test', className: 'shared-test', selectedAttribute: 'aria-pressed', dynamicLayout: true };
try {
  install('document', main.window.document);
  install('window', main.window);
  const firstDoc = document, secondDoc = foreign.window.document;
  const firstRows = trackDocument(firstDoc), secondRows = trackDocument(secondDoc);
  let externalKeys = 0;
  const external = () => { externalKeys++; };
  firstDoc.addEventListener('keydown', external, true);
  const input = initializeInputModality();
  assert.equal(typeof input?.destroy, 'function', 'input modality must return a real resource owner');
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'pointer');
  const keyboardCallback = firstRows.find(row => row.type === 'keydown' && row.callback !== external).callback;
  firstDoc.dispatchEvent(new main.window.KeyboardEvent('keydown', { key: 'Tab' }));
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'keyboard');
  assert.equal(initializeInputModality(), input);
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'keyboard', 'repeat init must not reset live keyboard modality');
  assert.equal(firstRows.length, 3, 'one external and two owned listeners');
  const otherInput = initializeInputModality(secondDoc);
  secondDoc.dispatchEvent(new foreign.window.KeyboardEvent('keydown'));
  assert.equal(secondDoc.documentElement.dataset.inputModality, 'keyboard');
  firstDoc.dispatchEvent(new main.window.Event('pointerdown'));
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'pointer');
  assert.equal(secondDoc.documentElement.dataset.inputModality, 'keyboard');
  input.destroy(); input.destroy();
  assert.equal(firstRows.length, 1); assert.equal(firstRows[0].callback, external);
  firstDoc.documentElement.dataset.inputModality = 'external-value';
  keyboardCallback(new main.window.KeyboardEvent('keydown'));
  firstDoc.dispatchEvent(new main.window.KeyboardEvent('keydown'));
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'external-value', 'stale callbacks/destroy must not rewrite external attributes');
  assert.equal(firstDoc.documentElement.dataset.other, 'keep'); assert.equal(externalKeys, 2);
  const rebuiltInput = initializeInputModality();
  assert.notEqual(rebuiltInput, input); input.destroy();
  firstDoc.dispatchEvent(new main.window.KeyboardEvent('keydown'));
  assert.equal(firstDoc.documentElement.dataset.inputModality, 'keyboard');
  rebuiltInput.destroy(); otherInput.destroy();
  assert.equal(secondRows.length, 0);
  firstDoc.removeEventListener('keydown', external, true); assert.equal(firstRows.length, 0);

  const clock = frames(), otherClock = frames(), observers = observeResources(), otherObservers = observeResources();
  const media = [], otherMedia = [];
  main.window.matchMedia = () => {
    const query = mediaQuery(main.window); media.push(query); return query;
  };
  foreign.window.matchMedia = () => {
    const query = mediaQuery(foreign.window); otherMedia.push(query); return query;
  };
  install('requestAnimationFrame', callback => clock.request(callback));
  install('cancelAnimationFrame', id => clock.cancel(id));
  install('performance', { now: () => clock.now() });
  install('ResizeObserver', observers.Observer);
  foreign.window.requestAnimationFrame = callback => otherClock.request(callback);
  foreign.window.cancelAnimationFrame = id => otherClock.cancel(id);
  Object.defineProperty(foreign.window, 'performance', { value: { now: () => otherClock.now() }, configurable: true });
  foreign.window.ResizeObserver = otherObservers.Observer;

  const a = fixture(firstDoc), b = fixture(firstDoc, 0), c = fixture(secondDoc, 0);
  const externalFrame = clock.request(() => {});
  assert.equal(externalFrame, 0);
  const aController = createLiquidSwitchMotion(a.buttons, options);
  assert.equal(clock.pending.has(externalFrame), true, 'initial settle cannot cancel an unrelated zero-ID frame');
  clock.cancel(externalFrame);
  assert.equal(typeof aController?.destroy, 'function', 'liquid switch must expose destroy');
  assert.equal(createLiquidSwitchMotion(a.buttons, options), aController, 'same root returns its live controller');
  assert.equal(a.root.querySelectorAll('svg').length, 1); assert.equal(media.length, 1); assert.equal(observers.active.size, 1);
  const aSvg = a.root.querySelector('svg');
  assert.equal(aSvg.querySelector('path').getAttribute('d'), liquidOutline({ center: 260, width: 180, height: 68, tail: 0 }), 'initial DOM selection is retained and the two 40px-gap tracks now meet at their midpoint');
  const bController = createLiquidSwitchMotion(b.buttons, { ...options, id: 'second-test' });
  const cController = createLiquidSwitchMotion(c.buttons, { ...options, id: 'foreign-test' });
  assert.equal(observers.active.size, 2); assert.equal(otherObservers.active.size, 1);
  assert.equal(c.root.querySelector('svg').ownerDocument, secondDoc);
  aController.animate(a.buttons[0]); bController.animate(b.buttons[1]); cController.animate(c.buttons[1]);
  assert.equal(clock.pending.size, 2); assert.equal(otherClock.pending.size, 1, 'each document owns its scheduler');
  cController.refresh();
  assert.equal(otherClock.pending.has(0), true, 'refresh must recognize zero as an active owned frame');
  const staleTick = [...clock.pending.values()][0];
  const staleObserver = observers.created[0].callback, staleMedia = [...media[0].listeners][0];
  const measurements = a.measurements();
  let writes = 0;
  for (const node of [aSvg, ...aSvg.querySelectorAll('*')]) {
    const set = node.setAttribute.bind(node);
    node.setAttribute = (...args) => { writes++; return set(...args); };
  }
  aController.destroy(); aController.destroy();
  assert.equal(a.root.querySelector('svg'), null); assert.equal(a.root.classList.contains('has-liquid-switch'), false);
  assert.equal(a.root.className, 'unrelated-layout');
  assert.equal(clock.pending.size, 1); assert.equal(otherClock.pending.size, 1);
  assert.equal(observers.created[0].disconnects, 1); assert.equal(media[0].listeners.size, 0);
  staleTick(clock.now() + 500); staleObserver(); media[0].matches = true; staleMedia();
  aController.animate(a.buttons[1]); aController.refresh();
  assert.equal(writes, 0, 'destroyed/queued work cannot even mutate its detached SVG');
  assert.equal(a.measurements(), measurements, 'destroyed callbacks do not perform layout work');
  assert.equal(clock.pending.size, 1); assert.equal(a.root.querySelector('svg'), null);
  assert.equal(a.buttons[1].getAttribute('aria-pressed'), 'true', 'decoration never changes business selection');
  const next = createLiquidSwitchMotion(a.buttons, options), nextSvg = a.root.querySelector('svg');
  const nextPath = nextSvg.querySelector('path').getAttribute('d');
  assert.equal(nextPath, liquidOutline({ center: 260, width: 180, height: 68, tail: 0 }), 'rebuild reads current DOM selection instead of stale target');
  aController.destroy(); aController.refresh(); aController.animate(a.buttons[0]); staleTick(clock.now() + 900);
  assert.equal(a.root.querySelector('svg'), nextSvg); assert.equal(nextSvg.querySelector('path').getAttribute('d'), nextPath);
  assert.equal(a.root.classList.contains('has-liquid-switch'), true);
  next.animate(a.buttons[0]);
  const interrupted = [...clock.pending.values()].at(-1);
  next.animate(a.buttons[1]);
  const activePath = nextSvg.querySelector('path').getAttribute('d'), scheduled = clock.pending.size;
  interrupted(clock.now() + 100);
  assert.equal(nextSvg.querySelector('path').getAttribute('d'), activePath, 'cancelled earlier flight cannot overwrite current flight');
  assert.equal(clock.pending.size, scheduled);
  const nextQuery = media.at(-1); nextQuery.matches = true; nextQuery.emit();
  assert.equal(clock.pending.size, 1, 'reduced motion settles only its own root');
  next.destroy(); bController.destroy(); cController.destroy();
  assert.equal(clock.pending.size, 0); assert.equal(otherClock.pending.size, 0);
  assert.equal(observers.active.size, 0); assert.equal(otherObservers.active.size, 0);
  assert.ok([...media, ...otherMedia].every(query => query.listeners.size === 0));

  const decorated = fixture(firstDoc, 0);
  decorated.root.classList.add('has-liquid-switch');
  const foreignSvg = firstDoc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  foreignSvg.setAttribute('class', options.className); foreignSvg.dataset.otherDecoration = 'keep'; decorated.root.prepend(foreignSvg);
  const decoration = createLiquidSwitchMotion(decorated.buttons, { ...options, id: 'new-decoration' });
  assert.ok(decoration, 'unknown decoration with the same class must not cause silent null ownership');
  assert.equal(decorated.root.querySelectorAll('svg').length, 2);
  decoration.destroy();
  assert.equal(decorated.root.querySelector('svg'), foreignSvg);
  assert.equal(decorated.root.classList.contains('has-liquid-switch'), true, 'pre-existing classes belong to the caller');
  install('ResizeObserver', undefined);
  const noObserver = createLiquidSwitchMotion(decorated.buttons, { ...options, id: 'no-observer' });
  const sharedQuery = media.at(-1);
  let externalMediaChanges = 0;
  const externalMedia = () => { externalMediaChanges++; };
  sharedQuery.addEventListener('change', externalMedia);
  noObserver.refresh(); noObserver.destroy();
  assert.equal(sharedQuery.listeners.size, 1, 'destroy unregisters only its own media listener');
  sharedQuery.emit();
  assert.equal(externalMediaChanges, 1);
  sharedQuery.removeEventListener('change', externalMedia);
  assert.equal(decorated.root.querySelector('svg'), foreignSvg);
  assert.ok(media.every(query => query.listeners.size === 0));
  console.log('Shared UI lifecycle PASS: modality listener symmetry/idempotence/reinit/isolation; motion RAF/observer/media symmetry, queued/stale flight guards, current DOM selection, per-root/document scheduling, owned-only decoration cleanup and no-ResizeObserver fallback.');
} finally {
  documents.forEach(dom => dom.window.close());
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}
