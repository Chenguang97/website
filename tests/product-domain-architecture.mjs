import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd(),edges=new Map(),visited=new Set();
function visit(file) {
 if(visited.has(file))return;visited.add(file);
 const source=fs.readFileSync(file,'utf8'),imports=[...source.matchAll(/(?:import\s+(?:[^;]*?\s+from\s+)?|export\s+[^;]*?\s+from\s+)["']([^"']+)["']/g)].map(match=>match[1]);
 const dependencies=[];
 for(const name of imports) {
  if(name.startsWith('node:')){assert.equal(name,'node:crypto','Business graph uses only crypto; A owns IO/auth/storage');continue;}
  assert(name.startsWith('.'),'No external runtime package is required for B');
  assert(!name.includes('?'),'One canonical identity per module');
  const target=path.resolve(path.dirname(file),name),relative=path.relative(root,target);
  assert(relative.startsWith('js/domain/')||relative.startsWith('server/product/'),'No frontend/core/DOM/application state coupling');
  assert(!['store.mjs','auth.mjs','http.mjs','data-store.js','config.js'].includes(path.basename(target)),'A boundary is injected, never imported');
  dependencies.push(target);visit(target);
 }
 edges.set(file,dependencies);
}
visit(path.join(root,'server/product/domain-service.mjs'));visit(path.join(root,'server/product/product-api.mjs'));
function acyclic(file,stack=[]) {assert(!stack.includes(file),'No domain/business dependency cycle');for(const next of edges.get(file)||[])acyclic(next,[...stack,file]);}
for(const file of edges.keys())acyclic(file);
console.log(`Product domain dependency PASS: ${visited.size} canonical native-ESM business/pure modules, no A runtime/frontend coupling or cycles.`);
