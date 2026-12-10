// Optional real-browser regression; npm test:browser or node this file.
// Only synthetic accounts, a new temporary SQLite DB and isolated headless contexts.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {seedProductDatabase} from '../scripts/product-db.mjs';
import {openProductStore} from '../server/product/store.mjs';
import {createProductServer} from '../server/product/http.mjs';
import {createProductApi} from '../server/product/product-api.mjs';

const out=process.env.ROLE_LAYOUT_EVIDENCE || await fs.mkdtemp(path.join(os.tmpdir(),'website-role-layout-'));
await fs.mkdir(out,{recursive:true});
const now=new Date('2026-12-10T10:00:00Z'),databasePath=path.join(out,'fixture-'+Date.now()+'.sqlite');
await seedProductDatabase({databasePath,now});
const store=openProductStore({databasePath}),emails={};
store.transaction(()=>{for(const role of ['coach','student']){
  const user=store.listUsers().find(x=>x.email===role+'@icecoach.test');
  emails[role]=role+'.long.registration.address.'+'x'.repeat(24)+'@example.test';
  store.updateUser(user.id,{email:emails[role]});
}});
const before=JSON.stringify(store.readWorkspace());store.close();
const server=createProductServer({databasePath,clock:()=>now,businessHandler:createProductApi()});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const origin='http://127.0.0.1:'+server.address().port;
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
let browser;const checks=[],errors=[];
function check(name,condition){assert(condition,name);checks.push(name)}
try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  for(const role of ['coach','student']){
    const context=await browser.newContext({viewport:{width:390,height:1000},timezoneId:'America/Phoenix'});
    const response=await context.request.post(origin+'/api/auth/login',{headers:{Origin:origin},data:{email:emails[role],password:'LocalTest2026!',entryRole:role}});
    assert.equal(response.status(),200,await response.text());
    const page=await context.newPage();await page.clock.setFixedTime(now);page.on('pageerror',x=>errors.push(x.message));
    let commands=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/api/commands'))commands++});
    await page.goto(origin+'/'+role+'/');await page.locator('[data-account-trigger]').waitFor();
    for(const zoom of [1,1.25,1.5]){
      await page.evaluate(z=>document.documentElement.style.zoom=String(z),zoom);
      if(role==='student')await page.locator('#studentAccountPanelTab').click();
      else await page.locator('[data-coach-panel="profilePanel"]').click();
      const identity=page.locator(role==='student'?'#studentAccountEmail':'[data-coach-login-email]');
      check(role+' '+zoom+' full readonly email',await identity.innerText()===emails[role]&&!await identity.evaluate(n=>n.matches('input,select,textarea,[contenteditable="true"]')));
      check(role+' '+zoom+' no identity clipping',await identity.evaluate(n=>!['hidden','clip'].includes(getComputedStyle(n).overflowX)&&getComputedStyle(n).textOverflow!=='ellipsis'&&n.scrollWidth<=n.clientWidth+1));
      check(role+' '+zoom+' profile fits page',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
      await page.screenshot({path:path.join(out,role+'-identity-'+zoom+'.png'),fullPage:true});
      if(role==='student'){
        await page.locator('#studentBookPanelTab').click();
        for(const mode of ['week','day']){
          await page.locator('[data-view-mode="'+mode+'"]').click();
          check('student '+zoom+' '+mode+' host fits page',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
          if(mode==='week')check('student '+zoom+' retains all seven days',await page.locator('#studentSlots .calendar-day').count()===7);
        }
        await page.locator('#studentBookingsPanelTab').click();await page.locator('[data-history-view="calendar"]').click();
        check('student '+zoom+' single history calendar',await page.locator('.student-history-week-calendar').count()===1);
        check('student '+zoom+' history fits page',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
      }
    }
    check(role+' layout checks issue no business commands',commands===0);await context.close();
  }
  check('No runtime errors',errors.length===0);
  check('Viewing layout preserves workspace exactly',JSON.stringify(server.productStore.readWorkspace())===before);
  await fs.writeFile(path.join(out,'result.json'),JSON.stringify({passed:true,count:checks.length,checks,errors,databasePath,headless:true,normalHttp:true},null,2));
  console.log('Role layout browser PASS: '+checks.length+' real identity/wrapping/calendar checks; '+out);
}catch(error){await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({error:error.stack,checks,errors,databasePath},null,2));throw error}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
