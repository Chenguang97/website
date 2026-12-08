import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as cssTree from 'css-tree';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'css/coach-profile.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'coach/index.html'), 'utf8');
// Task5 legitimately removes the old permanent toolbar in this shared stylesheet.
const allowed = selector => /^\.coach-open-actions(?:>|\s|$)|coach-global-home|page-back-nav>.role-home-link|#coachEditingRangeTrigger|#coachEditingRangeSummary|\.availability-panel \.(?:liquid-switch\.)?availability-method-switch|coach-schedule-week-navigation>\.calendar-side-arrow|#previousCalendarWeek,#previousScheduleWeek/.test(selector);
function unrelated(css) {
  const rows = [], context = [];
  cssTree.walk(cssTree.parse(css), { enter(node) {
    if (node.type === 'Atrule') context.push(`${node.name}:${node.prelude ? cssTree.generate(node.prelude) : ''}`);
    if (node.type === 'Rule' && !allowed(cssTree.generate(node.prelude))) rows.push([context.slice(), cssTree.generate(node)]);
  }, leave(node) { if (node.type === 'Atrule') context.pop(); } });
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
assert.equal(unrelated(source), '6ad7827429b0a51babc864afc2339f42219f4ffbd38cdc8a4bd059d0311060fe', 'Unrelated CSS remains at a9e53ad, excluding the separately approved obsolete task5 toolbar cleanup');

// Resolve only root vars and explicit width media for DOM cascade checks.
// JSDOM is not a layout/ink engine: widths below are test viewports, not screenshots.
function cssFor(width) {
  const tokens = {}, sheets = [];
  function emit(nodes) {
    return [...nodes].map(node => {
      if (node.type === 'Atrule' && node.name === 'media') {
        const query = cssTree.generate(node.prelude);
        if (query.includes('prefers-reduced-motion')) return '';
        const limits = [...query.matchAll(/(min|max)-width:(\d+)px/g)];
        if (limits.length) return limits.every(([, kind, value]) => kind === 'min' ? width >= Number(value) : width <= Number(value)) ? emit(node.block.children) : '';
      }
      return cssTree.generate(node);
    }).join('\n');
  }
  for (const [, href] of html.matchAll(/<link\b[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/g)) {
    const file = path.resolve(root, 'coach', href), ast = cssTree.parse(fs.readFileSync(file, 'utf8'));
    cssTree.walk(ast, { visit: 'Rule', enter(rule) {
      if (cssTree.generate(rule.prelude) !== ':root') return;
      for (const item of rule.block.children) if (item.type === 'Declaration' && item.property.startsWith('--')) tokens[item.property] = cssTree.generate(item.value).trim();
    } });
    sheets.push(emit(ast.children));
  }
  let css = sheets.join('\n');
  for (let i = 0; i < 12; i++) css = css.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g, (original, name, fallback) => tokens[name] ?? fallback ?? original);
  // JSDOM does not merge the generic font:inherit shorthand with stronger
  // longhands correctly. Expand that existing shorthand, preserving specificity.
  return css.replace(/font:inherit(?=[;}])/g, 'font-family:inherit;font-size:inherit;font-weight:inherit;font-style:inherit;font-variant:inherit;font-stretch:inherit;line-height:inherit');
}
const dom = new JSDOM(html, { url: 'https://appearance.test/coach/' });
const { document: d } = dom.window;
d.querySelectorAll('link[rel="stylesheet"]').forEach(node => node.remove());
const style = d.createElement('style'); d.head.append(style);
const home = d.querySelector('.page-back-nav > .role-home-link');
const range = d.getElementById('coachEditingRangeTrigger'), summary = d.getElementById('coachEditingRangeSummary');
summary.textContent = '每周安排 · 2026-12-07 — 2026-12-13';
const modes = [...d.querySelectorAll('.availability-method-switch > button')];
try {
  for (const width of [540, 760, 1024, 1440]) {
    style.textContent = cssFor(width);
    const css = element => dom.window.getComputedStyle(element);
    // Task1: actual live element, not the obsolete coach-global-home class.
    for (const signedIn of [false, true]) {
      home.parentElement.classList.toggle('account-page-nav', signedIn);
      assert.equal(home.getAttribute('href'), '../index.html');
      assert.equal(home.textContent.trim(), '角色入口');
      assert.equal(css(home).minHeight, '44px'); assert.equal(css(home).padding, '8px 12px');
      assert.equal(css(home).fontSize, '14px'); assert.equal(css(home).alignItems, 'center');
      assert.equal(css(home.querySelector('svg')).width, '20px');
      assert.notEqual(css(home).position, 'fixed');
    }
    // Task2: equal line-height, baseline alignment within a centered/wrappable row.
    assert.equal(css(range).alignItems, 'baseline'); assert.equal(css(range).alignContent, 'center');
    assert.equal(css(range).lineHeight, '20px'); assert.equal(css(summary).lineHeight, '20px');
    assert.equal(css(summary).fontSize, '12px'); assert.equal(css(summary).fontWeight, '400');
    assert.equal(css(range).fontSize, '14px'); assert.equal(css(range).flexWrap, 'wrap');
    assert.equal(css(summary).overflowWrap, 'anywhere');
    assert.equal(range.getAttribute('aria-controls'), 'coachBaseAvailabilitySettings');
    // Task3: independently sized buttons with real SVG, no static selected fill.
    assert.equal(css(modes[0].parentElement).width, 'max-content');
    for (const button of modes) {
      assert.equal(css(button).flexGrow, '0'); assert.equal(css(button).flexShrink, '0');
      assert.equal(css(button).padding, '8px 18px'); assert.equal(css(button).gap, '10px');
      assert.equal(css(button).whiteSpace, 'nowrap'); assert.equal(css(button).backgroundColor, 'rgba(0, 0, 0, 0)');
    }
    // Task4: preserve source glyph/accessibility/actions; hide only font paint.
    for (const [id, glyph, label] of [['previousCalendarWeek','‹','上一周'],['nextCalendarWeek','›','下一周'],['previousScheduleWeek','‹','上一周'],['nextScheduleWeek','›','下一周']]) {
      const button = d.getElementById(id);
      assert.equal(button.textContent, glyph); assert.equal(button.getAttribute('aria-label'), label);
      assert.equal(css(button).fontSize, '0px'); assert.equal(css(button).lineHeight, '0');
      assert.equal(css(button).display, 'flex'); assert.equal(css(button).alignItems, 'center'); assert.equal(css(button).justifyContent, 'center');
      assert.equal(css(button).width, '44px'); assert.equal(css(button).height, '44px');
    }
  }
  // Border ink is two polygons, not a glyph box. Check the declared transforms
  // center their union bounds; this does not claim anti-aliased browser pixels.
  const rules = [];
  cssTree.walk(cssTree.parse(source), { visit: 'Rule', enter(rule) { rules.push({ selector: cssTree.generate(rule.prelude), values: Object.fromEntries([...rule.block.children].filter(n => n.type === 'Declaration').map(n => [n.property, cssTree.generate(n.value)])) }); } });
  const chevron = rules.find(rule => rule.selector.includes('coach-schedule-week-navigation>.calendar-side-arrow::before'));
  const left = rules.find(rule => rule.selector.includes('#previousCalendarWeek,#previousScheduleWeek)::before'));
  const size = parseFloat(chevron.values.width), border = parseFloat(chevron.values['border-top']);
  assert.equal(size, 8); assert.equal(border, 2);
  for (const transform of [chevron.values.transform, left.values.transform]) {
    const [, shift, angle] = transform.match(/translateX\((-?[\d.]+)px\) rotate\(([\d.]+)deg\)/);
    const radians = Number(angle) * Math.PI / 180, half = size / 2;
    const points = [[0,0],[size,0],[size,size],[size-border,size],[size-border,border],[0,border]].map(([x,y]) => [
      (x-half)*Math.cos(radians)-(y-half)*Math.sin(radians)+half+Number(shift),
      (x-half)*Math.sin(radians)+(y-half)*Math.cos(radians)+half,
    ]);
    for (const axis of [0,1]) {
      const coordinates = points.map(point => point[axis]);
      assert(Math.abs((Math.min(...coordinates)+Math.max(...coordinates))/2-half) < .00001);
    }
  }
  console.log('Tasks1/2/4 CSS DOM PASS: 540/760/1024/1440 style contracts, live role entry, mixed-type line boxes, unchanged arrow names/glyphs and mathematically centered border ink. No browser pixel/zoom claim.');
} finally { dom.window.close(); }

// Task3: exercise the existing shared motion owner with unequal/resized bounds,
// including CSS-zoom-equivalent rect scales and a hidden/then-visible root.
const motionDom = new JSDOM('<div class="method-switch liquid-switch availability-method-switch"><button aria-selected="true">日历</button><button aria-selected="false">时段总览</button></div>');
const old = Object.fromEntries(['document','window','requestAnimationFrame','cancelAnimationFrame','ResizeObserver','performance'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
let now = 0, serial = 0, observer, reduced = false;
const frames = new Map();
try {
  globalThis.document = motionDom.window.document; globalThis.window = motionDom.window;
  globalThis.requestAnimationFrame = fn => { frames.set(++serial, fn); return serial; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
  const media = { get matches(){ return reduced; }, addEventListener(_type,fn){ this.change=fn; },removeEventListener(){} };
  window.matchMedia = () => media;
  globalThis.ResizeObserver = class { constructor(callback){ this.callback=callback; this.disconnected=false; observer=this; } observe(){} disconnect(){this.disconnected=true;} };
  const rootNode = document.querySelector('div'), buttons = [...rootNode.querySelectorAll('button')];
  let widths = [96,140], zoom = 1, visible = false;
  rootNode.getBoundingClientRect = () => ({left:80*zoom,top:20*zoom,width:visible?(widths[0]+widths[1]+8)*zoom:0,height:visible?50*zoom:0});
  buttons.forEach((button,index) => { button.getBoundingClientRect = () => ({left:(84+(index?widths[0]:0))*zoom,top:24*zoom,width:widths[index]*zoom,height:42*zoom}); });
  const { initializeAvailabilityMethodMotion, animateAvailabilityMethod } = await import('../js/coach/availability/method-motion.js');
  const controller = initializeAvailabilityMethodMotion(buttons);
  assert.strictEqual(initializeAvailabilityMethodMotion(buttons), controller);
  assert(observer, 'dynamicLayout must use the shared ResizeObserver capability');
  const step = elapsed => {now+=elapsed;const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn(now));};
  const pathData = () => rootNode.querySelector('path').getAttribute('d');
  function assertFits(index) {
    const values=pathData().match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    const xs=values.filter((_,i)=>i%2===0),ys=values.filter((_,i)=>i%2===1);
    const rect=rootNode.getBoundingClientRect(),target=buttons[index].getBoundingClientRect(),scale=rect.height/88;
    assert(Math.abs(Math.min(...xs)*scale+rect.left-target.left)<.001);
    assert(Math.abs((Math.max(...xs)-Math.min(...xs))*scale-target.width)<.001);
    assert(Math.abs((Math.max(...ys)-Math.min(...ys))*scale-target.height)<.001);
  }
  visible=true;observer.callback();assertFits(0);
  const origin=pathData();animateAvailabilityMethod(buttons[1]);step(80);
  assert(frames.size>0);assert.notEqual(pathData(),origin,'Actual spring/deformation frames still render');
  step(2000);assertFits(1);
  assert.equal(buttons[0].getAttribute('aria-selected'),'true','Motion never takes selection ownership');
  for(const pair of [[94,138],[90,130],[96,144],[100,150]])for(const factor of [1,1.25,1.5]){
    widths=pair;zoom=factor;observer.callback();assertFits(1);
  }
  reduced=true;media.change();animateAvailabilityMethod(buttons[0]);assert.equal(frames.size,0);assertFits(0);
  widths=[110,176];controller.refresh();assertFits(0);
  const retired=observer;controller.destroy();controller.destroy();assert(retired.disconnected);assert.equal(rootNode.querySelectorAll('svg').length,0);
  retired.callback();assert.equal(rootNode.querySelectorAll('svg').length,0);
  const fresh=initializeAvailabilityMethodMotion(buttons);assert.equal(rootNode.querySelectorAll('svg').length,1);assertFits(0);fresh.destroy();
  console.log('Task3 liquid PASS: real dynamic owner, hidden reveal, unequal widths, resize+refresh, 1/1.25/1.5 rect scales, moving spring frames, reduced motion, destroy/reinit and ARIA ownership. Bounds are explicit test fixtures, not browser text measurement.');
} finally {
  motionDom.window.close();
  for(const [key,descriptor] of Object.entries(old))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
}
