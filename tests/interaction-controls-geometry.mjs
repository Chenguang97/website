import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('');
import { measureSwitchLayout } from '../js/ui/switch-geometry.js';
import { liquidOutline } from '../js/ui/liquid-motion.js';
// Inspect the actual emitted Bezier contours, not label rectangles or a CSS radius.
function contour(shape) {
 const tokens=liquidOutline({...shape,tail:0}).match(/[MLCZ]|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
 let at=0,point,first;const points=[],tangents=[];
 while(at<tokens.length){const command=tokens[at++];if(command==='Z')break;
  if(command==='M'||command==='L'){point=[+tokens[at++],+tokens[at++]];first??=point;points.push(point);}
  else if(command==='C'){
   const start=point,c1=[+tokens[at++],+tokens[at++]],c2=[+tokens[at++],+tokens[at++]],end=[+tokens[at++],+tokens[at++]];
   points.push(c1,c2); // convex hull bounds prove containment between samples too
   for(let i=1;i<=100;i++){const t=i/100,u=1-t;points.push([0,1].map(axis=>u*u*u*start[axis]+3*u*u*t*c1[axis]+3*u*t*t*c2[axis]+t*t*t*end[axis]));}
   tangents.push({point:end,vector:[end[0]-c2[0],end[1]-c2[1]]});point=end;
  }else assert.fail(`Unexpected SVG command ${command}`);
 }
 return {points,tangents,left:Math.min(...points.map(p=>p[0])),right:Math.max(...points.map(p=>p[0]))};
}
try {
for(const representation of ['plain', 'DOMRect', 'DOMRectReadOnly']) for(const widths of [[86,146],[93.25,93.25],[108,108,108],[87.33,151.1,112.75]])for(const gap of [0,4])for(const height of [44,50,56.39]) {
 let x=17.25+8;const rectangles=widths.map(width=>{const rect={left:x,width,height:height-8};x+=width+gap;return rect;});
 const bounds={left:17.25,width:x-17.25+8-gap,height};
 const makeRect=rect=>representation==='plain'?rect:new dom.window[representation](rect.left,0,rect.width,rect.height);
 const measuredBounds=makeRect(bounds), measuredRects=rectangles.map(makeRect), identities=measuredRects.slice();
 if(representation!=='plain') for(const rect of [measuredBounds,...measuredRects]) {
  assert.equal(Object.hasOwn(rect,'left'),false,'exercise actual prototype geometry getters');
  assert.deepEqual(Object.keys(rect),[],'native DOMRect cannot be normalized by spreading own properties');
 }
 const inputSnapshot=JSON.stringify([measuredBounds,measuredRects]);
 const layout=measureSwitchLayout(measuredBounds,measuredRects);
 assert(layout.every(item=>Object.values(item).every(Number.isFinite)),`${representation}: every capsule coordinate must be finite`);
 assert.equal(JSON.stringify([measuredBounds,measuredRects]),inputSnapshot,'bounds and rectangle data remain unchanged');
 measuredRects.forEach((rect,i)=>assert.equal(rect,identities[i],'input rectangle identities remain unchanged'));
 const paths=layout.map(contour);
 for(let i=0;i<paths.length-1;i++){
  const a=paths[i],b=paths[i+1];assert(Math.abs(a.right-b.left)<1e-8,'actual stable outline extrema have exactly one common boundary, no gap/positive intersection');
  const ta=a.tangents.find(t=>Math.abs(t.point[0]-a.right)<1e-8),tb=b.tangents.find(t=>Math.abs(t.point[0]-b.left)<1e-8);
  assert(ta&&tb);assert(Math.abs(ta.point[1]-44)<1e-8&&Math.abs(tb.point[1]-44)<1e-8,'same actual contour contact point');
  assert(Math.abs(ta.vector[0])<1e-8&&Math.abs(tb.vector[0])<1e-8&&Math.abs(ta.vector[1])>0&&Math.abs(tb.vector[1])>0,'both Bezier tangents vertical at contact');
  assert(a.points.every(p=>p[0]<=b.left+1e-8)&&b.points.every(p=>p[0]>=a.right-1e-8),'interiors occupy disjoint half-planes, intersection has zero area');
 }
}
assert.equal(measureSwitchLayout({width:0,height:0},[]),null,'hidden layout deferred');
console.log('interaction-controls-geometry PASS: 72 plain/real DOMRect/DOMRectReadOnly layouts, finite coordinates, unchanged input data/identities; exact cubic contact/tangents/disjoint interiors for equal/unequal widths, gaps and subpixels.');
} finally { dom.window.close(); }
