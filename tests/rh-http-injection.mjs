import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createProductApi } from './fixtures/native-http.mjs';
import { registerProductRoutes } from '../server/product-routes.mjs';
import { createHttpApp } from '../server/hono-http.mjs';
import { captured } from './fixtures/native-http.mjs';
import { setup, now } from './product-domain-support/fixture.mjs';
const { store } = setup();
const api = createProductApi();
const neverLookup = () => { throw Error('HTTP must not invoke standalone compatibility lookup'); };
Object.defineProperties(neverLookup, { routes: { value: api.routes }, serviceFor: { value: api.serviceFor }, errorResponse: { value: api.errorResponse } });
const http = async input => { const app=createHttpApp();let handled=false,handlerResponse;app.use("*",async(c,next)=>{await next();handlerResponse=c.res.clone();});registerProductRoutes(app,neverLookup,()=>{handled=true;return input;});app.notFound(c=>c.body(null));const req=new Request(input.url,{method:['TRACE'].includes(input.req.method)?'GET':input.req.method});if(input.req.method==='TRACE')Object.defineProperty(req,'method',{value:'TRACE'});const response=await app.fetch(req);if(handled)await captured(handlerResponse,input.res);return handled; };
async function call(handler, path, method) {
 let output;
 const res = { writeHead(status, headers) { output = { status, headers }; }, end(body) { output.body = body; } };
 const handled = await handler({ req: { method, headers: {}, productBody: {} }, res, url: new URL(path, 'http://local'), store, now });
 return { handled, output };
}
const baseline=JSON.parse(fs.readFileSync(new URL('./fixtures/rh-http-baseline.json',import.meta.url),'utf8'));
let count=0;
for (const path of ['/api/bootstrap','/api/availability','/api/coaches/coach1/public','/api/coaches/%ZZ/public','/api/commands','/api/schedule/preview','/api','/api/coaches//public','/api/bootstrap/','/missing']) {
 for (const method of ['GET','POST','HEAD','OPTIONS','TRACE','PROPFIND']) {
  const expected=baseline.find(row=>row.path===path&&row.method===method).result;
  if(!expected.handled)expected.output=undefined;
  assert.deepEqual(await call(http,path,method),expected,`${method} ${path}`);count++;
 }
}
assert(Object.isFrozen(api.routes));assert(api.routes.every(Object.isFrozen));
console.log(`Hono injection PASS: ${count} direct/HTTP contract comparisons; HTTP uses native descriptor registration, never standalone lookup; immutable single route table; NO TCP.`);
