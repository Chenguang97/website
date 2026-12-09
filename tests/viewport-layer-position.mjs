import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from './fixtures/owner-build.mjs';

const bundle = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { positionAnchoredLayer, positionViewportLayer } from './js/ui/anchored-position.js';
  ` }, bundle: true, write: false, format: 'iife', globalName: 'placementTest',
})).outputFiles[0].text;
const dom = new JSDOM('<button id="anchor"></button><div id="parent"><div id="panel"></div></div>', { runScripts: 'outside-only' });
try {
  const w = dom.window, d = w.document;
  w.eval(bundle);
  const panel = d.getElementById('panel'), parent = d.getElementById('parent'), anchor = d.getElementById('anchor');
  let width = 540, height = 1000, zoom = 1, fixed = false;
  let naturalWidth = 340, naturalHeight = 439.296875;
  const origin = () => fixed ? { left: 0, top: 0 } : { left: width - 261, top: 525.359375 };
  const localWidth = () => Math.min(naturalWidth, parseFloat(panel.style.maxWidth) || Infinity);
  const localHeight = () => Math.min(naturalHeight, parseFloat(panel.style.maxHeight) || Infinity);
  Object.defineProperties(w, { innerWidth: { get: () => width }, innerHeight: { get: () => height } });
  Object.defineProperties(panel, {
    offsetWidth: { get: localWidth },
    offsetHeight: { get: localHeight },
    offsetParent: { get: () => fixed ? null : parent },
  });
  const rect = (left, top, boxWidth, boxHeight) => ({ left, top, width: boxWidth, height: boxHeight, right: left + boxWidth, bottom: top + boxHeight });
  parent.getBoundingClientRect = () => rect(origin().left, origin().top, 200 * zoom, 44 * zoom);
  anchor.getBoundingClientRect = () => rect(width - 70, Math.min(height - 60, 473), 44 * zoom, 44 * zoom);
  panel.getBoundingClientRect = () => rect(
    origin().left + (parseFloat(panel.style.left) || 0) * zoom,
    origin().top + (parseFloat(panel.style.top) || 0) * zoom,
    localWidth() * zoom, localHeight() * zoom,
  );
  // This fixture reproduces the parent's real 540px failure in the old path.
  w.placementTest.positionAnchoredLayer({ anchor, panel, strategy: 'absolute', fallbackParent: parent });
  assert.equal(panel.getBoundingClientRect().right, 619);
  let checks = 0;
  for (const viewportWidth of [540, 760, 1440]) {
    width = viewportWidth;
    for (const scale of [1, 1.25, 1.5]) {
      zoom = scale;
      for (const viewportHeight of [1000, 300]) {
        height = viewportHeight;
        for (const isFixed of [false, true]) {
          fixed = isFixed;
          naturalWidth = fixed ? 280 : 340;
          naturalHeight = fixed ? 56 : 439.296875;
          panel.removeAttribute('style');
          w.placementTest.positionViewportLayer({ anchor, panel });
          const box = panel.getBoundingClientRect();
          const description = JSON.stringify({ width, height, zoom, fixed, box });
          assert(box.left >= 8 - .001 && box.right <= width - 8 + .001, description);
          assert(box.top >= 8 - .001 && box.bottom <= height - 8 + .001, description);
          if (naturalHeight * zoom > height - 16) {
            assert.equal(panel.style.overflowY, 'auto');
            assert(Math.abs(parseFloat(panel.style.maxHeight) * zoom - (height - 16)) < .001);
          }
          // Position again after a resize/scroll-style callback; no coordinate drift.
          w.placementTest.positionViewportLayer({ anchor, panel });
          assert.deepEqual(panel.getBoundingClientRect(), box);
          checks++;
        }
      }
    }
  }
  console.log(`Viewport placement PASS: old right=619 reproduced; ${checks} explicit absolute/fixed geometry fixtures at 540/760/1440, 100/125/150%, normal/short height; bounded scroll size and repeated placement without drift. Not a browser layout claim.`);
} finally { dom.window.close(); }
