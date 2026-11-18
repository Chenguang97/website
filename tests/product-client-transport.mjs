import assert from 'node:assert/strict';
import { createProductClient } from '../js/service/client.js';
import { safeNextPath, afterAuthPath, roleDestination, loginDestination } from '../js/service/navigation.js';
const origin = 'https://service.test';
const user = { id: 'u1', name: 'Real user', email: 'real@example.test', role: 'coach', status: 'active', coachId: 'real-coach' };
const data = { schemaVersion: 1, coachProfiles: {}, slots: [], scheduling: {}, blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [], availability: [{ sourceSlotId: 'actual-source', start: '09:00' }], availabilityWindow: { start: '2035-01-01', end: '2035-01-31' } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = value => ({ service: true, user: value, csrfToken: value ? 'csrf-one' : null });
for (const response of [new Response('<html>404 Not Found</html>', { status: 404, headers: { 'Content-Type': 'text/html' } }), json({ error: '接口不存在。' }, 404), new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } })]) {
  const client = createProductClient({ origin, staticFile: false, fetchImpl: async () => response });
  assert.equal((await client.getSession()).mode, 'demo');
  assert.equal((await client.login({ email: 'x', password: 'x' })).ok, false, 'demo never pretends authentication'); client.destroy();
}
for (const response of [json({ code: 'unauthenticated', message: 'login' }, 401), json({ error: 'bad' }, 500), json({ error: 'different404' }, 404), new Response('{invalid', { status: 404, headers: { 'Content-Type': 'application/json' } }), new Response('bad', { status: 200 })]) {
  const client = createProductClient({ origin, staticFile: false, fetchImpl: async () => response });
  assert.equal((await client.getSession()).ok, false); assert.notEqual(client.readContext().mode, 'demo'); client.destroy();
}
{
  const client = createProductClient({ origin, staticFile: false, fetchImpl: async () => { throw Error('offline'); } });
  assert.equal((await client.getSession()).code, 'network'); assert.equal(client.readContext().mode, 'error'); client.destroy();
}
{
  let calls = 0;
  const client = createProductClient({ staticFile: true, fetchImpl: () => { calls++; throw Error(); } });
  assert.equal((await client.getSession()).mode, 'demo'); assert.equal(calls, 0); client.destroy();
}
let calls = [], revision = 1, commandFailure = true, responseUser = user, pathFailure = null;
const client = createProductClient({ origin, staticFile: false, createId: () => 'same-command', fetchImpl: async (url, options) => {
  const path = new URL(url).pathname; calls.push({ path, options });
  if (pathFailure) return pathFailure();
  if (path === '/api/auth/session') return json(session(responseUser));
  if (path === '/api/auth/login' || path === '/api/auth/register' || path === '/api/auth/change-password') return json(session(responseUser));
  if (path === '/api/auth/logout') { responseUser = null; return json(session(null)); }
  if (path === '/api/bootstrap') return json({ service: true, user: responseUser, revision, data, capabilities: { email: false } });
  if (path === '/api/availability') return json({ok:true,revision:99,slots:[{id:'actual-source',sourceSlotId:'actual-source',start:'09:00',lessonId:'L'}]});
  if (path === '/api/commands') {
    if (commandFailure) { commandFailure = false; throw Error('lost reply'); }
    return json({ ok: true, revision, result: { accepted: true }, data });
  }
  throw Error('Unexpected request');
} });
assert.equal((await client.getSession()).ok, true);
assert.equal(client.readContext().service, true);
const beforeReplacement = calls.length;
assert.equal((await client.login({ email: user.email, password: 'long-private-password', remember: true })).code, 'switch-required');
assert.equal(calls.length, beforeReplacement, 'signed identity cannot be overwritten before an explicit switch');
assert.equal((await client.logout()).ok, true);
assert.equal(calls.at(-1).options.headers['X-CSRF-Token'], 'csrf-one', 'signed logout retains CSRF protection');
assert.equal(client.readSession().user, null);
responseUser = user; // Explicit mock of the next valid credentials response after logout.
assert.equal((await client.login({ email: user.email, password: 'long-private-password', remember: true })).ok, true);
const login = calls.at(-1); assert.equal(login.options.credentials, 'same-origin'); assert.equal(login.options.headers['X-CSRF-Token'], undefined, 'fresh anonymous login has no stale CSRF token'); assert.equal(JSON.parse(login.options.body).remember, true);
assert.equal((await client.getBootstrap()).ok, true);
const cache = client.readBootstrap(); assert.strictEqual(client.readBootstrap(), cache); assert(Object.isFrozen(cache.data.slots));
assert.equal(cache.data.availability[0].sourceSlotId,'actual-source');assert.equal(cache.data.availabilityWindow.end,'2035-01-31');
const offered = await client.getAvailability({coachId:'coach-real',date:'2035-01-08',lessonId:'L',location:'Zoom'});
assert.equal(offered.ok,true);assert.equal(offered.data.revision,99);assert.equal(offered.data.slots[0].sourceSlotId,'actual-source');assert.strictEqual(client.readBootstrap(),cache,'partial query must not promote bootstrap revision');assert.equal(calls.at(-1).options.method,'GET');assert.equal(new URL(calls.at(-1).path,'https://service.test').pathname,'/api/availability');
assert.equal((await client.getAvailability({actorId:'spoof'})).code,'query');

const command = client.createCommand('save-profile', { profile: { coachId: 'real-coach', unknown: { values: [1] } } }, { expectedRevision: 1 });
assert.throws(() => command.payload.profile.unknown.values.push(2));
const lost = await client.executeCommand(command); assert.equal(lost.code, 'network'); assert.strictEqual(client.readBootstrap(), cache);
assert.equal(calls.filter(c => c.path === '/api/commands').length, 1, 'no implicit mutation retry');
revision = 2;
assert.equal(Object.hasOwn(client, "retryCommand"), false, "Ownerless retry convenience is retired");
const replay = await client.executeCommand(command); assert.equal(replay.ok, true); assert.equal(replay.command.id, command.id);
const commandCalls = calls.filter(c => c.path === '/api/commands'); assert.equal(commandCalls[0].options.body, commandCalls[1].options.body); assert.equal(commandCalls[1].options.headers['Idempotency-Key'], command.id);
assert.equal(client.readBootstrap().revision, 2); assert.equal(client.readBootstrap().user.id, user.id, 'command cache retains session actor');
revision = 3; await client.getBootstrap(); const newest = client.readBootstrap();
revision = 2; const oldReplay = await client.executeCommand(command); assert.equal(oldReplay.ok, true); assert.equal(oldReplay.stale, true); assert.strictEqual(client.readBootstrap(), newest);
assert.equal((await client.getBootstrap()).code, 'stale-response'); assert.strictEqual(client.readBootstrap(), newest);
pathFailure = () => json({ ok: false, code: 'revision-conflict', message: 'stale', details: { revision: 4 } }, 409);
const conflict = await client.executeCommand(command); assert.equal(conflict.code, 'revision-conflict'); assert.equal(conflict.status, 409); assert.strictEqual(client.readBootstrap(), newest);
pathFailure = () => json({ error: '接口不存在。' }, 404); assert.equal((await client.getSession()).ok, false); assert.notEqual(client.readContext().mode, 'demo', 'known service cannot downgrade');
pathFailure = null; revision = 4;
await client.changePassword({ currentPassword: 'old-value', newPassword: 'new-long-value' }); assert.equal(calls.at(-1).path, '/api/auth/change-password');
await client.getBootstrap(); await client.logout(); assert.equal(client.readBootstrap(), null); assert.equal(client.readSession().user, null);
assert.equal((await client.register({ name: 'x', email: 'x', password: 'x', role: 'admin' })).code, 'role');
client.destroy(); assert.equal((await client.getSession()).code, 'disposed');
for (const input of ['//evil.test/', 'https://evil.test/', '/student/../admin/index.html', '/student/\\evil', '/student/login/index.html', '/%2f%2fevil']) assert.equal(safeNextPath(input, { origin, role: 'student' }), '/student/index.html');
assert.equal(safeNextPath('/student/index.html?coach=coach-new&access=full', { origin, role: 'student' }), '/student/index.html?coach=coach-new');
assert.equal(afterAuthPath({ role: 'student' }, { origin, search: '?coach=coach-new' }), '/student/index.html?coach=coach-new');
// Abort/timeout is typed and cleans the owned transport; mocked transport only.
const timed = createProductClient({ origin, staticFile: false, timeoutMs: 5, fetchImpl: (_, options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(Error('abort')))) });
assert.equal((await timed.getSession()).code, 'timeout'); timed.destroy();
console.log('Product client transport PASS (mock fetch): static-only demo, sticky service, auth/CSRF/remember, typed errors, explicit idempotent retry, frozen monotonic same-actor cache, safe next, timeout/dispose. No real backend exercised.');

for(const href of ['http://localhost:63342/website/student/login/index.html?coach=alex','file:///Users/test/website/student/login/index.html?coach=alex']){
 const location=new URL(href),prefix=location.protocol==='file:'?'/Users/test/website':'/website';
 assert.equal(roleDestination('coach',location),`${prefix}/coach/index.html`);assert.equal(loginDestination('admin',location),`${prefix}/admin/login/index.html`);
 assert.equal(afterAuthPath({role:'student'},location),`${prefix}/student/index.html?coach=alex`);
 assert.equal(safeNextPath(`${prefix}/student/index.html?access=full&coach=alex`,{origin:location.origin,href:location.href,pathname:location.pathname,role:'student'}),`${prefix}/student/index.html?coach=alex`);
 assert.equal(safeNextPath('/student/index.html',{origin:location.origin,href:location.href,pathname:location.pathname,role:'student'}),`${prefix}/student/index.html`);
}

{
 let release;
 const scoped = createProductClient({origin,staticFile:false,fetchImpl:async url=>{
   const path=new URL(url).pathname;if(path==='/api/auth/session')return json(session(user));if(path==='/api/auth/logout')return json(session(null));
   return new Promise(resolve=>{release=resolve;});
 }});
 await scoped.getSession();const pending=scoped.getAvailability({coachId:'real',date:'2035-01-08'});await scoped.logout();release(json({ok:true,revision:1,slots:[{sourceSlotId:'private-old'}]}));assert.equal((await pending).code,'superseded');scoped.destroy();
}

{
 const waiting=[];let immediate=false;
 const same=createProductClient({origin,staticFile:false,fetchImpl:async url=>{
  const path=new URL(url).pathname;if(path==='/api/auth/session')return json(session(user));
  if(path==='/api/commands')return json({ok:true,revision:7,result:{},data:{...data,availability:[{start:'old-clock'}]}});
  return new Promise(resolve=>waiting.push(resolve));
 }});
 await same.getSession();const older=same.getBootstrap(),newer=same.getBootstrap();
 waiting[1](json({service:true,user,revision:7,data:{...data,availability:[{start:'new-clock'}]}}));assert.equal((await newer).ok,true);const fresh=same.readBootstrap();
 waiting[0](json({service:true,user,revision:7,data:{...data,availability:[{start:'old-clock'}]}}));assert.equal((await older).code,'stale-response');assert.strictEqual(same.readBootstrap(),fresh);
 const replay=await same.executeCommand(same.createCommand('save-profile',{profile:{}},{id:'already-committed',expectedRevision:6}));assert.equal(replay.ok,true);assert.equal(replay.stale,true);assert.strictEqual(same.readBootstrap(),fresh,'same-revision receipt must not roll back a newer rolling projection');same.destroy();
}

{
 const nullLogin=createProductClient({origin,staticFile:false,fetchImpl:async()=>json(session(null))});await nullLogin.getSession();assert.equal((await nullLogin.login({email:'real@test',password:'long-real-value'})).code,'protocol');nullLogin.destroy();
}

// Expected identity transitions are not protocol errors; verify using the real
// session endpoint before any old scope can be used again (mock transport here).
for (const transition of ['approval','expired','suspended']) {
 const pending={...user,status:'pending'};const initial=transition==='approval'?pending:user;
 const actual=transition==='approval'?user:null;let sessionReads=0;
 const changing=createProductClient({origin,staticFile:false,fetchImpl:async url=>{
  if(new URL(url).pathname==='/api/auth/session'){sessionReads++;return json(session(sessionReads===1?initial:actual));}
  return json({service:true,user:actual,revision:1,data});
 }});
 await changing.getSession();const changed=await changing.getBootstrap();
 assert.equal(changed.ok,false);assert.equal(changed.code,transition==='approval'?'identity-changed':'session-expired');assert.equal(changed.reload,true);assert.equal(changed.requiresAuth,transition!=='approval');assert.equal(changed.sessionRefreshed,true);assert.equal(sessionReads,2);
 assert.equal(changing.readContext().reloadRequired,true);assert.equal(changing.readBootstrap(),null);assert.equal(changing.readSession().user?.status,actual?.status);
 assert.equal((await changing.getBootstrap()).code,changed.code,'no permanent protocol/pending retry loop');assert.equal((await changing.getAvailability({date:'2035-01-08'})).code,changed.code);assert.equal((await changing.executeCommand({id:'old',expectedRevision:0,type:'book',payload:{}})).code,changed.code);changing.destroy();
}
