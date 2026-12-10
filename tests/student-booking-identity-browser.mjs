import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createDevServer } from '../server/dev-server.mjs';
// Parent-run check: isolated headless browser, ephemeral server; no personal profile.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.BOOKING_EVIDENCE || '/private/tmp/booking-identity-browser';
await fs.mkdir(output, { recursive: true });
const server = createDevServer();
let browser;
try {
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 browser = await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE}: {})});
 const page = await browser.newPage({viewport:{width:1440,height:1100}});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}/student/index.html?access=full`);
 await page.waitForSelector('.student-time-option');
 await page.locator('.student-time-option').first().click();
 await page.locator('#studentSlotOptionsList [data-action="book"]').first().click();
 await page.locator('#bookingDialog').waitFor({state:'visible'});
 assert.equal(await page.locator('#studentEmail').isVisible(),false);
 assert.equal(await page.locator('#studentEmail').inputValue(),'student@example.com');
 assert.equal(await page.locator('#bookingLocation').isVisible(),true);
 const geometry=await page.locator('#bookingDialog').boundingBox();
 assert(geometry.width>0 && geometry.x>=0 && geometry.x+geometry.width<=1440);
 await page.screenshot({path:`${output}/self-1440.png`,fullPage:true});
 await page.locator('#bookingForSelf').uncheck();
 assert.equal(await page.locator('#studentEmail').isVisible(),true);
 await page.locator('#studentName').fill('Other attendee');
 await page.locator('#studentEmail').fill('bad');
 assert.equal(await page.locator('#bookingForm').evaluate(form=>form.checkValidity()),false);
 await page.screenshot({path:`${output}/other-1440.png`,fullPage:true});
 const before=await page.evaluate(async()=>JSON.stringify((await import('/js/core/state.js')).readScheduleState().publishedSlots));
 await page.locator('#closeDialog').click();
 assert.equal(await page.evaluate(async()=>JSON.stringify((await import('/js/core/state.js')).readScheduleState().publishedSlots)),before);
 assert.deepEqual(errors,[]);
 console.log('Booking headless desktop PASS: geometry, self identity, other validation, close without submit; screenshots '+output);
} finally { await browser?.close(); if(server.listening) await new Promise(resolve=>server.close(resolve)); }
