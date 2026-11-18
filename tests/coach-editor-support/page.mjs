import fs from 'node:fs';
import { build } from '../fixtures/owner-build.mjs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { setup, now } from '../product-domain-support/fixture.mjs';
// Actual role/client/owner/backend business with explicit in-memory transactional
// store and mock transport. This is not HTTP, SQLite or native-browser evidence.
const code = (await build({ stdin: { contents: `
export { ready } from './js/coach-entry.js';
export async function api() { return {
  app: await import('./js/coach/app.js'),
  owner: await import('./js/core/state.js'),
  profile: await import('./js/coach/profile/save-controller.js'),
  photo: await import('./js/coach/profile/photo-controller.js'),
  requests: await import('./js/coach/bookings/request-actions.js'),
  details: await import('./js/coach/bookings/details-actions.js'),
  service: await import('./js/coach/service-controller.js'),
  bookings: await import('./js/coach/bookings/service-commands.js'),
  availability: await import('./js/coach/availability/actions.js'),
  navigation: await import('./js/coach/navigation.js'),
  render: await import('./js/coach/render.js'),
  model: await import('./js/coach/availability/work-time-model.js'),
  planner: await import('./js/coach/availability/planner-actions.js'),
  localBookings: await import('./js/coach/bookings/actions.js'),
  scope: await import('./js/coach/availability/planner-state.js'),
  editor: await import('./js/coach/bookings/request-editor.js'),
  requestRender: await import('./js/coach/bookings/request-render.js'),
  refresh: await import('./js/coach/bookings/refresh.js'),
  plannerRender: await import('./js/coach/availability/planner-render.js'),
  config: await import('./js/core/config.js'),
  client: (await import('./js/service/runtime.js')).productClient,

}; }
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'coachTest', plugins: [{ name: 'coach-journal-inspection', setup(api) {
  api.onLoad({filter: /[/\\]js[/\\]coach[/\\]service-controller\.js$/}, args => ({ contents: fs.readFileSync(args.path,'utf8') + `
export function inspectTestJournal() { return [...pending.values()].map(item => ({ running: item.running, hasView: Boolean(item.view), hasRecorder: Boolean(item.recordReceipt) })); }
`, loader:'js' }));
} }] })).outputFiles[0].text;
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const plain = value => JSON.parse(JSON.stringify(value));
export async function page({ pending = false, configure } = {}) {
  const backend = setup();
  configure?.(backend);
  if (pending) backend.store.transaction(() => backend.store.updateUser('c1', { status: 'pending' }));
  const commands = [], errors = [];
  let currentActor = "c1";
  let delay = null, refreshDelay = null, lost = false, reject = false, sessions = 0;
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync('coach/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''), {
    url: 'https://coach.test/coach/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      const RealDate = w.Date;
      w.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return new RealDate(now).getTime(); } };
      w.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
      w.ResizeObserver = class { observe(){} disconnect(){} };
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLDialogElement.prototype.showModal = function(){this.open=true;};
      w.HTMLDialogElement.prototype.close = function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
      w.confirm = () => true;
      w.fetch = async (url, options) => {
        const path = new URL(url).pathname;
        const actor = backend.store.findUserById(currentActor);
        if (path === '/api/auth/session') { sessions++; return json({service:true,user:actor,csrfToken:'csrf'}); }
        if (path === '/api/bootstrap') {
          const snapshot=backend.service.bootstrap(actor, now);
          if (refreshDelay) { const wait=refreshDelay;refreshDelay=null;await wait; }
          return json(snapshot);
        }
        if (path === '/api/commands') {
          const command = JSON.parse(options.body); commands.push(command);
          if (delay) { const wait = delay; delay=null; await wait; }
          if (reject) { reject=false; return json({ok:false,code:'revision-conflict',message:'conflict'},409); }
          try {
            const result = backend.service.execute(actor, command, now);
            if (lost) { lost=false; throw Object.assign(Error('lost after commit'),{lost:true}); }
            return json(result);
          } catch(error) { if(error.lost)throw error; return json({ok:false,code:error.code,message:error.message},error.status||500); }
        }
        throw Error(path);
      };
    },
  });
  dom.window.eval(code);
  await dom.window.coachTest.ready;
  const api = await dom.window.coachTest.api();
  return { dom, w:dom.window, d:dom.window.document, api, backend, commands, errors,
    actor(id) { currentActor=id; },
    holdRefresh() { let resolve; refreshDelay=new Promise(done=>{resolve=done;}); return resolve; },
    hold() { let resolve; delay=new Promise(done=>{resolve=done;}); return resolve; }, lose(){lost=true;}, reject(){reject=true;} };
}
export const tick = () => new Promise(resolve => setTimeout(resolve, 0));
