import assert from 'node:assert/strict';
import { createSchedulingRouteHandler } from './fixtures/native-http.mjs';
import { createProductApi } from './fixtures/native-http.mjs';
// The exported compatibility ports must preserve raw method/path semantics
// even when called directly, with no socket/headers on an unmatched request.
const scheduling = createSchedulingRouteHandler();
for (const method of ['GET','HEAD','POST','OPTIONS','TRACE','PROPFIND']) {
  for (const pathname of ['/api','/api/scheduling','/api/scheduling/status/','/api/scheduling/route/','/missing']) {
    assert.equal(await scheduling({method}, {}, pathname),false);
  }
}
const api = createProductApi();
for (const method of ['GET','HEAD','OPTIONS','TRACE']) {
  for (const pathname of ['/api','/api/coaches//public','/api/coaches/a/b/public','/api/bootstrap/','/missing']) {
    assert.equal(await api({req:{method},res:{},url:new URL(pathname,'http://local')}),false);
  }
}
const written=[];
const res={writeHead(status,headers){written.push({status,headers});},end(body){written.at(-1).body=body;}};
assert.equal(await scheduling({method:'GET'},res,'/api/scheduling/status'),true);
assert.deepEqual(written,[{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'},body:'{"configured":false}'}]);
for(const method of ['HEAD','OPTIONS','TRACE','PROPFIND'])assert.equal(await scheduling({method}, {}, '/api/scheduling/status'),false);
console.log('Hono route ports PASS: exact paths/raw methods, unknown handled=false, no domain initialization for unknown paths, original header/body contract; NO TCP.');

const { setup, now } = await import('./product-domain-support/fixture.mjs');
const {store}=setup();
async function call(path,method='GET',user=null,body) {
 let output;
 const res={writeHead(status,headers){output={status,headers};},end(value){output.body=JSON.parse(value);}};
 const handled=await api({req:{method,headers:{},productBody:body},res,url:new URL(path,'http://local'),user,store,now});
 return {handled,...output};
}
for(const path of ['/api/bootstrap','/api/availability','/api/coaches/coach1/public']) {
 assert.equal((await call(path)).status,path === '/api/availability' ? 401 : 200,path);
 for(const method of ['HEAD','OPTIONS','TRACE','PROPFIND','POST']) {
  const response=await call(path,method);
  assert.equal(response.handled,true);assert.equal(response.status,405);
  assert.equal(response.body.code,'method-not-allowed');
 }
}
assert.equal((await call('/api/coaches/%ZZ/public')).body.code,'invalid-url');
for(const path of ['/api/commands','/api/schedule/preview']) {
 for(const method of ['GET','HEAD','OPTIONS'])assert.equal((await call(path,method)).body.code,'method-not-allowed');
}
assert.equal((await call('/api/commands','POST',null,{})).body.code,'idempotency-required');
assert.equal((await call('/api/schedule/preview','POST',store.findUserById('s1'),{dates:[]})).status,403);
console.log('Product Hono routes PASS: real fixture bootstrap/availability/public, malformed ID, exact method errors, command key protection and preview permission retained.');
