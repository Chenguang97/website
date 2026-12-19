// Independent headless, route-backed static demo. No TCP, user profile or real service.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
// Default: the project's own dependency. PLAYWRIGHT_MODULE can point at another playwright install.
const playwrightModule=process.env.PLAYWRIGHT_MODULE || 'playwright';
let chromium;
try {
 ({chromium}=createRequire(import.meta.url)(playwrightModule));
} catch(error) {
 // Only explain a missing playwright itself; any other load error stays as it is.
 if(error?.code!=='MODULE_NOT_FOUND' || !String(error.message).includes(`'${playwrightModule}'`)) throw error;
 console.error(process.env.PLAYWRIGHT_MODULE
  ? `nine-shared-browser 无法运行：找不到 PLAYWRIGHT_MODULE 指定的 playwright（${playwrightModule}）。\n解决办法：把 PLAYWRIGHT_MODULE 改成 playwright 安装目录的绝对路径，或者去掉 PLAYWRIGHT_MODULE，改用项目依赖里的 playwright。`
  : `nine-shared-browser 无法运行：项目依赖里找不到 playwright（node_modules 里没有安装它）。\n解决办法二选一：在项目根目录运行 npm install --save-dev playwright（会改 package.json 和 package-lock.json）；或者设置 PLAYWRIGHT_MODULE=已安装的 playwright 目录的绝对路径。`);
 process.exit(1);
}
const root=process.cwd(),out=process.env.NINE_SHARED_EVIDENCE || '/private/tmp/nine-shared-browser';
await fs.mkdir(out,{recursive:true});
const result={passed:false,headless:true,transport:'isolated route-backed static demo, no TCP/auth/service proof',measurements:[],errors:[]};
let browser;
try {
 browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.BROWSER_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 for(const viewport of [{width:1440,height:1000},{width:1024,height:1000},{width:390,height:900}])for(const zoom of viewport.width===1440?[1,1.25]:[1]){
  const roles={};
  for(const role of ['coach','student']){
   const context=await browser.newContext({viewport,timezoneId:'America/Phoenix'}), page=await context.newPage();
   page.on('pageerror',e=>result.errors.push(String(e)));
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!=='http://nine-controls.test')return route.fulfill({status:404,body:'Not found'});
    if(u.pathname.startsWith('/api/')){assert.equal(route.request().method(),'GET','no remote mutation commands');return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'接口不存在。'})});}
    const file=path.resolve(root,'.'+decodeURIComponent(u.pathname)+(u.pathname.endsWith('/')?'index.html':''));
    assert(file.startsWith(root+path.sep));
    const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};
    try{return await route.fulfill({status:200,contentType:mime[path.extname(file)]||'application/octet-stream',body:await fs.readFile(file)});}catch{return route.fulfill({status:404,body:'Not found'});}
   });
   await page.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'));
   await page.goto('http://nine-controls.test/'+role+'/'+(role==='student'?'?access=full':''));
   await page.locator(role==='coach'?'.coach-tabs.has-liquid-tabs, .coach-tabs:not(.has-liquid-tabs)':'[data-student-panel="studentBookingsPanel"]').waitFor();
   await page.evaluate(z=>document.documentElement.style.zoom=String(z),zoom);
   await page.waitForTimeout(850);
   const read=selector=>page.locator(selector).evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect(),s=getComputedStyle(n);return{x:b.x,y:b.y,width:b.width,height:b.height,font:s.fontSize,padding:s.padding,gap:s.gap,radius:s.borderRadius,color:s.color,background:s.backgroundColor,svg:n.querySelector('use')?.getAttribute('href')||null};}));
   // The fourth control moved from the action strip to the clickable date title.
   async function dateControls(scope) {
    const title = scope+' .date-navigation-heading > button.date-navigation-title';
    const trigger = page.locator(title);
    assert.equal(await trigger.count(),1);
    assert(await trigger.isVisible());
    assert.equal(await trigger.getAttribute('aria-haspopup'),'dialog');
    assert.equal(await trigger.locator('.date-navigation-chevron').count(),1);
    const buttons = await read(scope+' .date-navigation-actions > button');
    assert.equal(buttons.length,3);
    return [...buttons,...await read(title)];
   }
   roles[role]={tabs:(await read('.primary-page-tabs'))[0],items:await read('.primary-page-tabs > button'),dateGroups:[],viewSwitches:[]};
   // Visit all navigation owners using the actual existing app events.
   if(role==='coach'){
    await page.locator('[data-coach-panel="availabilityPanel"]').click();await page.waitForTimeout(650);
    roles[role].dateGroups.push(await dateControls('.availability-week-row'));
    roles[role].viewSwitches.push(await read('.availability-method-switch > button'));
    await page.locator('[data-coach-panel="bookingsPanel"]').click();await page.waitForTimeout(650);
    roles[role].dateGroups.push(await dateControls('.booking-week-navigation'));
    roles[role].viewSwitches.push(await read('.booking-view-switch:not(.availability-method-switch) > button'));
   }else{
    roles[role].dateGroups.push(await dateControls('.student-date-navigation'));
    await page.locator('[data-student-panel="studentBookingsPanel"]').click();await page.waitForTimeout(650);
    assert.equal(await page.locator('[data-history-view="list"]').getAttribute('aria-pressed'),'true','default stays list');
    roles[role].viewSwitches.push(await read('.student-history-view-switch > button'));
    await page.locator('[data-history-view="calendar"]').click();await page.waitForTimeout(650);
    roles[role].dateGroups.push(await dateControls('#studentHistoryCalendarNavigation'));
   }
   for (const buttons of roles[role].dateGroups) {
    assert.equal(buttons.length,4);
    for (const [i,b] of buttons.slice(0,3).entries()) {
     assert(Math.abs(b.height-44*zoom)<.1);
     assert(Math.abs(b.width-(i===1?76:44)*zoom)<.1);
     assert.equal(b.radius,'8px');
    }
    const title = buttons[3];
    assert(title.svg.endsWith('#calendar-grid'));
    assert(title.width>44*zoom && title.height>=44*zoom);
    if(viewport.width>640) assert(Math.abs(title.height-44*zoom)<.1);
   }
   await page.screenshot({path:path.join(out,`${role}-${viewport.width}-zoom-${zoom}.png`),fullPage:true});
   await context.close();
  }
  const a=roles.coach.tabs,b=roles.student.tabs;
  // Three coach tabs vs four student tabs including the reserved request badge.
  assert.equal(roles.coach.items.length,3);
  assert.equal(roles.student.items.length,4);
  const narrow = viewport.width <= 640;
  assert(Math.abs(a.width-(narrow ? viewport.width-53 : 288*zoom))<.15);
  assert(Math.abs(b.width-(narrow ? viewport.width-53 : 516*zoom))<.15);
  assert(Math.abs(a.height-b.height)<.15,`same viewport: tab heights ${a.height}/${b.height}`);
  assert(Math.abs(a.x-b.x)<.15,`same viewport: tab x ${a.x}/${b.x}`);
  if(viewport.width===1440&&zoom===1){assert(Math.abs(a.x-189)<.1);assert(Math.abs(a.width-288)<.1);assert(Math.abs(a.height-56.390625)<.1);}
  for(const role of ['coach','student'])for(const i of roles[role].items){assert.equal(i.font,viewport.width<=640?'13px':'14px');assert(Math.abs(i.width-roles[role].items[0].width)<.1);}
  result.measurements.push({viewport,zoom,roles});
 }
 assert.deepEqual(result.errors,[]);result.passed=true;
 console.log('Nine shared browser PASS: actual static app events, same-viewport/zoom tabs, 4 date groups, shared SVG, default list; no TCP or live user profile.');
} catch(error){result.error=String(error.stack||error);process.exitCode=1;console.error(result.error);}
finally{await browser?.close();await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));}
