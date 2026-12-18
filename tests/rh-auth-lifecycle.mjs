import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
const bundle = buildSync({stdin:{contents:`export {initializeAuthPage} from './js/service/auth-page.js'; export {startServicePage} from './js/service/startup.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'rhAuth'}).outputFiles[0].text;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function page(html, path = '/student/login/index.html?coach=actual-coach') {
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(html, {url:`https://auth.test${path}`,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  dom.window.eval(bundle);
  return {dom,w:dom.window,d:dom.window.document,errors};
}
{
  const {dom,w,d,errors} = page(fs.readFileSync('student/login/index.html','utf8'));
  let user = null, finish, submits = 0;
  const client = {readSession:()=>({user}),readContext:()=>({mode:'service'}),getSession:async()=>({ok:true}),destroy(){},
    login:()=>{submits++;return new Promise(resolve=>{finish=resolve;});},register:()=>{throw Error('unexpected register');},logout:async()=>({ok:false,message:'保持当前身份'})};
  const controller = w.rhAuth.initializeAuthPage({role:'student',documentRoot:d,locationRoot:w.location,client,navigate(){throw Error('unexpected navigation');}});
  try {
    await controller.ready;
    const form = d.querySelector('[data-auth-form]'), email = form.elements.email, password = form.elements.password, name = form.elements.name;
    const originalMessage = d.querySelector('[data-auth-message]');
    email.value = 'native@example.test'; password.value = 'native unsent password'; password.focus();password.setSelectionRange(2,7);
    d.querySelector('[data-auth-recovery]').click();
    assert.equal(form.elements.email,email); assert.equal(form.elements.password,password);
    assert.equal(password.value,'native unsent password'); assert.equal(d.activeElement,password);
    assert.equal(password.selectionStart,2);assert.equal(password.selectionEnd,7);
    d.querySelector('[data-auth-register]').click();
    assert.equal(d.activeElement,name);assert.equal(name.required,true);
    d.querySelector('[data-auth-register]').click();
    assert.equal(form.elements.password,password);assert.equal(email.value,'native@example.test');assert.equal(name.required,false);
    form.dispatchEvent(new w.Event('submit',{cancelable:true}));
    assert.equal(submits,1);assert.equal(password.disabled,true);assert.equal(d.querySelector('[data-auth-submit]').textContent,'处理中…');
    form.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(submits,1);
    finish({ok:false,message:'<script>not markup</script>'});await tick();
    assert.equal(d.querySelector('[data-auth-message]'),originalMessage,'React keeps the live feedback node');
    assert.equal(originalMessage.textContent,'<script>not markup</script>');assert.equal(originalMessage.getAttribute('role'),'alert');assert.equal(originalMessage.querySelector('script'),null);
    assert.equal(form.elements.password,password);assert.equal(password.value,'native unsent password');assert.equal(password.disabled,false);
    controller.destroy();assert.equal(d.querySelector('[data-auth-identity]'),null);assert.equal(d.querySelector('[data-auth-role-link]'),null);
    const next = w.rhAuth.initializeAuthPage({role:'student',documentRoot:d,locationRoot:w.location,client,navigate(){}});await next.ready;
    assert.equal(d.querySelectorAll('[data-auth-identity]').length,1);assert.equal(form.elements.password,password);next.destroy();
    assert.deepEqual(errors,[]);
  } finally {controller.destroy();dom.window.close();}
}
{
  const {dom,w,d,errors} = page('<main><input id="native" value="draft"></main>', '/student/index.html');
  let calls=0, loads=0, destroyed=0, logouts=0, allow=false;
  const user={name:'Current <name>',email:'real@test',role:'student',status:'active'};
  const routes=[];
  const client={readContext:()=>({mode:'service',service:true}),readSession:()=>({user}),getSession:async()=>++calls===1?{ok:false,message:'network unavailable'}:{ok:true},getBootstrap:async()=>({ok:true}),
    logout:async()=>{logouts++;return {ok:true};},destroy(){destroyed++;}};
  try {
    const options={role:'student',client,documentRoot:d,locationRoot:{...w.location,pathname:w.location.pathname,search:w.location.search,origin:w.location.origin,href:w.location.href,replace:path=>routes.push(path),reload(){}},initializeOwner:async()=>({ok:true}),
      load:async()=>{loads++;return {beforeLogout:async()=>allow,destroy(){destroyed++;}};}};
    assert.equal((await w.rhAuth.startServicePage(options)).ok,false);assert.equal(loads,0);assert.equal(d.querySelector('main').hidden,true);
    d.querySelector('.service-gate button').click();await tick();
    assert.equal(loads,1);assert.equal(d.querySelector('.service-gate'),null);assert.equal(d.getElementById('native').value,'draft');
    d.querySelector('[data-account-trigger]').click();d.querySelector('[data-auth-logout]').click();await tick();
    assert.equal(logouts,0);assert.equal(d.getElementById('native').value,'draft');assert.equal(d.querySelector('[data-auth-switch-message]').hidden,true);
    allow=true;d.querySelector('[data-auth-logout]').click();await tick();
    assert.equal(logouts,1);assert.equal(d.getElementById('native'),null);assert.equal(d.querySelector('[data-account-control]'),null);assert.match(routes[0],/student\/login/);assert.match(d.body.textContent,/已退出当前账号/);assert.equal(destroyed,1);
    assert.deepEqual(errors,[]);
  } finally {dom.window.close();}
}
{
  const {dom,w,d,errors} = page('<main>private</main>','/student/index.html');
  let finish, logouts=0;
  const user={name:'Coach',email:'coach@test',role:'coach',status:'active'};
  const client={readContext:()=>({mode:'service',service:true}),readSession:()=>({user}),getSession:async()=>({ok:true}),
    logout:()=>{logouts++;return new Promise(resolve=>{finish=resolve;});},destroy(){}};
  try {
    const result = await w.rhAuth.startServicePage({role:'student',documentRoot:d,locationRoot:w.location,client,load(){throw Error('wrong role must not load');}});
    assert.equal(result.code,'role');assert.equal(d.querySelector('[data-auth-identity-field="name"]').textContent,'Coach');
    const logout=d.querySelector('[data-auth-logout]');logout.click();assert.equal(logout.disabled,true);logout.click();assert.equal(logouts,1);
    finish({ok:false,message:'<b>not confirmed</b>'});await tick();
    const feedback=d.querySelector('[data-auth-switch-message]');assert.equal(feedback.hidden,false);assert.equal(feedback.textContent,'<b>not confirmed</b>');assert.equal(feedback.querySelector('b'),null);assert.equal(logout.disabled,false);assert.equal(d.querySelector('main').hidden,true);
    w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}));assert.equal(d.querySelector('[data-auth-identity]'),null);assert.match(d.body.textContent,/正在重新验证/);
    assert.deepEqual(errors,[]);
  } finally {dom.window.close();}
}
console.log('React auth lifecycle PASS: native raw credential editors/selection, register toggle, real submit pending/error, safe feedback, destroy/remount; startup retry, guard cancellation, confirmed retirement, mismatch/error and BFCache disposal. Mock transport/jsdom only.');
