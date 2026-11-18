import assert from 'node:assert/strict';
import { createProductClient } from '../js/service/client.js';
import { isPublicTimetable, loginEntryPath, roleMismatchNotice, afterAuthPath } from '../js/service/navigation.js';
const user=role=>({id:role+'-id',role,status:'active',coachId:role==='coach'?'c1':null,name:'Real '+role,email:role+'@test.local'});
const data={coachProfiles:{},slots:[],scheduling:{configs:{}},blockedExceptions:[],bookingRequests:[],rinks:[],freestyleSessions:[],availability:[{date:'2035-01-01',start:'10:00',end:'10:30',hasOpenSlot:true}],availabilityWindow:{start:'2035-01-01',end:'2035-01-02'}};
const json=(body,status=200)=>({status,ok:status<400,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)});
for (const entryRole of ['student','coach','admin']) for (const role of ['student','coach','admin']) {
 const calls=[];let cookie=null;
 const c=createProductClient({origin:'https://role.test',fetchImpl:async(url,opts)=>{
  calls.push({url,opts});if(url.endsWith('/session'))return json({service:true,user:cookie,csrfToken:cookie?'csrf':null});
  const body=JSON.parse(opts.body);assert.equal(body.entryRole,entryRole);
  if(body.password!=='correct')return json({code:'invalid-credentials',message:'邮箱或密码不正确。'},401);
  if(body.entryRole!==role)return json({code:'role-mismatch',message:'wrong entry',details:{role}},409);
  cookie=user(role);return json({service:true,user:cookie,csrfToken:'csrf'});
 }});
 await c.getSession();
 const wrong=await c.login({email:'unverified@test.local',password:'bad',entryRole});assert.equal(wrong.status,401);assert.equal(wrong.details,undefined);assert.equal(cookie,null);
 const result=await c.login({email:'role@test.local',password:'correct',entryRole});
 assert.equal(result.ok,entryRole===role);assert.equal(c.readSession()?.user?.role||null,entryRole===role?role:null);
 if(entryRole!==role){assert.equal(result.code,'role-mismatch');assert.equal(cookie,null);}
 else {const n=calls.length;assert.equal((await c.login({email:'replace@test',password:'correct',entryRole})).code,'switch-required');assert.equal((await c.register({name:'x',email:'x@test',password:'long',role:'student'})).code,'switch-required');assert.equal(calls.length,n);}
 c.destroy();
}
{
 let cookie=user('student'), failLogout=true, release;
 const c=createProductClient({origin:'https://role.test',fetchImpl:async(url,opts)=>{
  if(url.endsWith('/session'))return json({service:true,user:cookie,csrfToken:'csrf'});
  if(url.endsWith('/logout')){if(failLogout)return json({code:'unavailable',message:'offline'},503);cookie=null;return json({service:true,user:null,csrfToken:null});}
  if(url.includes('/coaches/'))return json({service:true,profile:{id:'c1',name:'Real'}});
  if(release===true)return new Promise(done=>{release=()=>done(json({service:true,user:user('student'),revision:2,data}));});
  return json({service:true,user:cookie,revision:1,data});
 }});
 await c.getSession();await c.getBootstrap();await c.getPublicCoachProfile('c1');const saved=c.readBootstrap();
 assert.equal((await c.logout()).ok,false);assert.strictEqual(c.readBootstrap(),saved);assert(c.readPublicCoachProfile('c1'));assert.equal(c.readSession().user.id,'student-id');
 release=true;const late=c.getBootstrap();failLogout=false;assert.equal((await c.logout()).ok,true);
 assert.equal(c.readSession().user,null);assert.equal(c.readBootstrap(),null);assert.equal(c.readPublicCoachProfile('c1'),null);
 release();assert.equal((await late).ok,false);assert.equal(c.readBootstrap(),null);assert.equal(c.readSession().user,null);c.destroy();
}
{
 // Accurate legacy-danger envelope: cookie DID change. Client verifies actual
 // session, quarantines private caches, returns failure; no false safe success.
 const c=createProductClient({origin:'https://role.test',fetchImpl:async url=>json({service:true,user:url.endsWith('/session')&&!issued?null:user('admin'),csrfToken:'csrf'})});
 let issued=false;await c.getSession();issued=true;
 const r=await c.login({email:'x@test',password:'correct',entryRole:'student'});assert.equal(r.ok,false);assert.equal(r.sessionChanged,true);assert.equal(r.code,'role-mismatch');assert.equal(c.readSession().user.role,'admin');assert.equal(c.readBootstrap(),null);assert.equal(c.readContext().reloadRequired,true);c.destroy();
}
{
 const c=createProductClient({origin:'https://role.test',publicView:true,fetchImpl:async url=>url.endsWith('/session')?json({service:true,user:null,csrfToken:null}):json({service:true,user:user('coach'),revision:1,data})});
 await c.getSession();assert.equal((await c.getBootstrap()).code,'public-identity');assert.equal(c.readBootstrap(),null);assert.equal(c.readSession().user,null);c.destroy();
}
for(const signedRole of ['student','coach','admin']) {
 const cookie=user(signedRole),calls=[];
 const c=createProductClient({origin:'https://role.test',publicView:true,fetchImpl:async(url,opts)=>{calls.push({url,opts});assert.equal(opts.credentials,'omit');assert.equal(opts.method,'GET');return url.endsWith('/session')?json({service:true,user:null,csrfToken:null}):json({service:true,user:null,revision:1,data});}});
 await c.getSession();await c.getBootstrap();assert.equal(c.readSession().user,null);assert.equal(c.readBootstrap().user,null);assert.equal(cookie.role,signedRole);assert.deepEqual(c.readBootstrap().data.availability,data.availability);
 const n=calls.length;
 for(const action of [()=>c.login({entryRole:'student'}),()=>c.logout(),()=>c.register({role:'student'}),()=>c.changePassword({}),()=>c.executeCommand({}),()=>c.getPreview({})])assert.equal((await action()).code,'public-readonly');
 assert.throws(()=>c.createCommand('book',{}));assert.equal(calls.length,n);c.destroy();
 const bad=createProductClient({origin:'https://role.test',publicView:true,fetchImpl:async()=>json({service:true,user:cookie,csrfToken:'csrf'})});
 assert.equal((await bad.getSession()).code,'public-identity');assert.equal(bad.readSession(),null);assert.equal(bad.readBootstrap(),null);bad.destroy();
}
for(const path of ['/student/index.html','/website/student/index.html','/Users/test/site/student/index.html']) {
 const loc=new URL((path.startsWith('/Users/')?'file://':'https://role.test')+path+'?view=public&coach=c1');assert.equal(isPublicTimetable(loc),true);
 assert.match(loginEntryPath('student',loc),/student\/login\/index.html\?coach=c1$/);
 assert.equal(afterAuthPath(user('student'),loc),path+'?coach=c1');
 assert.equal(roleMismatchNotice('admin',loc).href,null);assert.equal(roleMismatchNotice('coach',loc).href.includes('/coach/login/'),true);
}
for(const url of ['https://x/coach/index.html?view=public','https://x/student/login/index.html?view=public','https://x/student/index.html?view=public&view=public'])assert.equal(isPublicTimetable(new URL(url)),false);
console.log('Role entry client PASS: role-specific typed login/no overwrite, truthful legacy mismatch, failed logout cache retention, late cache invalidation, explicit anonymous readonly credentials omit, strict path/mount/file/navigation. Mock transport, not backend/HTTP/browser proof.');
