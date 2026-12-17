// Fixed local-demo UI suite: no external accounts or persistent DB. The static
// runtime uses fresh browser-context demo storage; business/API suites are separate.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('/Applications/ChatGPT.app/Contents/Resources/cua_node/lib/node_modules/playwright');
const root=process.cwd(),out=process.argv[2]?path.resolve(process.argv[2]):await fs.mkdtemp(path.join(os.tmpdir(),'followup-c-'));
await fs.mkdir(out,{recursive:true});
let browser;const result={kind:'developer isolated static-demo headless, not real backend verification',source_root:root,cases:[],passed:false};
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'){res.writeHead(405);res.end();return;}
  if(url.pathname.startsWith('/api/')){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'接口不存在。'}));return;}
  const file=path.resolve(root,'.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
try {
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 result.origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 for(const width of [1440,980]) {
  const context=await browser.newContext({viewport:{width,height:1000}});
  try {
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.clock.setFixedTime(new Date('2035-01-01T15:00:00Z'));
   await page.goto(result.origin+'/coach/');await page.locator('#dragCalendar .calendar-cell').first().waitFor({state:'attached'});
   await page.locator('[data-coach-panel="availabilityPanel"]').click();await page.evaluate(()=>document.fonts.ready);
   const tips=page.locator('.coach-mode-tooltip:not([hidden])'),labels=page.locator('#coachArrangementMode label');
   for(let n=0;n<12;n++){await labels.nth(n%2).hover();assert.equal(await tips.count(),1);}
   await page.mouse.move(5,5);assert.equal(await tips.count(),0);
   await labels.first().click();await page.mouse.move(5,5);assert.equal(await tips.count(),0,'click then leave');
   await page.keyboard.press('Tab');await page.locator('#coachArrangementWeekly').focus();assert.equal(await tips.count(),1,'keyboard focus');
   await page.keyboard.press('Escape');assert.equal(await tips.count(),0);
   await page.locator('#coachPlannerFrom').focus();assert.equal(await tips.count(),0,'next control not covered');
   const read=()=>page.locator('.availability-week-row').evaluate(node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(document.querySelector('.availability-shared-week'));return{x:r.x,y:r.y,width:r.width,height:r.height,week:document.getElementById('calendarWeekStart').value,title:document.getElementById('availabilityWeekRange').textContent,border:s.borderBottomWidth};});
   await page.evaluate(()=>scrollTo(0,0));const before=await read();assert.equal(before.border,'0px');
   await page.locator('[data-method="dropdownPanel"]').click();await page.evaluate(()=>scrollTo(0,0));const after=await read();
   for(const key of ['x','y','width','height'])assert(Math.abs(before[key]-after[key])<.5,`stable ${key}: ${before[key]} vs ${after[key]}`);
   assert.equal(after.week,before.week);assert.equal(after.title,before.title);
   assert.equal(await page.locator('.dropdown-open-panel').evaluate(n=>getComputedStyle(n).borderTopWidth),'0px');
   await page.screenshot({path:path.join(out,`overview-${width}.png`),fullPage:true});
   await page.locator('[data-method="calendarPanel"]').click();await page.evaluate(()=>scrollTo(0,0));const again=await read();
   for(const key of ['x','y','width','height'])assert(Math.abs(before[key]-again[key])<.5,`return ${key}`);
   assert.notEqual(await page.locator('#dragCalendar .calendar-cell').first().evaluate(n=>getComputedStyle(n).borderBottomWidth),'0px');
   await page.screenshot({path:path.join(out,`calendar-${width}.png`),fullPage:true});assert.deepEqual(errors,[]);
   result.cases.push({width,passed:true,before,after,again});
  }finally{await context.close();}
 }
 result.passed=true;
}catch(error){result.error=String(error.stack||error);result.permission_limit=/EPERM|operation not permitted|permission denied/i.test(result.error);process.exitCode=1;}
finally{
 if(browser)await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
}
