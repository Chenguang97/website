import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createDevServer } from '../server/dev-server.mjs';

// Launch headless in a fresh context; never connect to a personal browser profile.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.WEEK_PICKER_EVIDENCE || '/private/tmp/website-week-navigation-evidence-20261116';
await fs.mkdir(output, { recursive: true });
const server = createDevServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, timezoneId: 'America/Phoenix' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const popup = page.locator('#availabilityWeekPopover');
const trigger = page.locator('#availabilityWeekTrigger');
// Use actual menu input events; month/year selection is separate from day confirmation.
async function chooseMenu(popup, field, value, { keyboard = false } = {}) {
  const menu = popup.locator(`[data-date-${field}]`);
  assert.equal(await menu.getAttribute('role'), 'combobox');
  if (keyboard) await menu.press('Enter'); else await menu.click();
  const list = page.locator(`[id="${await menu.getAttribute('aria-controls')}"]`);
  assert.equal(await list.isVisible(), true);
  const option = list.locator(`[role="option"][data-value="${value}"]`);
  assert.equal(await option.getAttribute('aria-disabled'), 'false');
  if (keyboard) {
    await menu.press('Home');
    const values = await list.locator('[role="option"][aria-disabled="false"]').evaluateAll(nodes => nodes.map(node => node.dataset.value));
    const index = values.indexOf(String(value)); assert.ok(index >= 0);
    for (let step = 0; step < index; step++) await menu.press('ArrowDown');
    assert.equal(await menu.getAttribute('aria-activedescendant'), await option.getAttribute('id'));
    await menu.press('Enter');
  } else await option.click();
  assert.equal(await list.isVisible(), false);
  assert.equal(await list.locator(`[role="option"][data-value="${value}"]`).getAttribute('aria-selected'), 'true');
  assert.equal(await popup.isVisible(), true, 'Menu selection keeps the date picker open');
}
const ensureRange = async () => { for (const id of ['coachPlannerFrom', 'coachPlannerTo']) assert.equal(await page.locator(`#${id}`).isVisible(), true); };
const snapshot = () => page.evaluate(async () => {
  const { readScheduleState, readAvailabilityChanges } = await import('/js/core/state.js');
  const state = readScheduleState();
  const { getPlanningScope } = await import('/js/coach/availability/planner-state.js');
  return JSON.stringify({ slots: state.slots, scheduling: state.scheduling, publishedSlots: state.publishedSlots, publishedScheduling: state.publishedScheduling, requests: state.bookingRequests, dirty: readAvailabilityChanges().dirty, scope: getPlanningScope(), from: document.querySelector('#coachPlannerFrom').value, to: document.querySelector('#coachPlannerTo').value, bookingWeek: document.querySelector('#exceptionCalendarWeekStart').value });
});
async function selectDay(date) {
  await trigger.click();
  assert.equal(await popup.isVisible(), true);
  await chooseMenu(popup, 'year', date.slice(0, 4));
  await chooseMenu(popup, 'month', String(Number(date.slice(5, 7)) - 1), { keyboard: true });
  await popup.locator(`[data-date="${date}"]`).click();
  await popup.locator('[data-date-action="confirm"]').click();
  assert.equal(await popup.isVisible(), false);
}
async function checkWeek(start, label) {
  assert.equal(await page.locator('#calendarWeekStart').inputValue(), start);
  if (label) assert.equal(await page.locator('#availabilityWeekRange').innerText(), label);
  const days = await page.locator('#dropdownOpenSlots [data-work-day]').evaluateAll(nodes => nodes.map(node => node.dataset.workDay));
  assert.equal(days.length, 7);
  assert.equal(days[0], start);
  const expected = await page.evaluate(async start => (await import('/js/core/utils-data.js')).addDaysIso(start, 6), start);
  assert.equal(days[6], expected);
  const gridDays = await page.locator('#dragCalendar .calendar-day[data-date]').evaluateAll(nodes => nodes.map(node => node.dataset.date));
  assert.deepEqual(gridDays, days, 'Calendar and overview display exactly the same seven dates');
}
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/coach/`);
  await page.locator('[data-coach-panel="availabilityPanel"]').click();
  const dates = await page.evaluate(async () => {
    const u = await import('/js/core/utils-data.js');
    const start = u.startOfWeekIso(u.addDaysIso(u.todayIso(), 14));
    return { start, end: u.addDaysIso(start, 6), todayWeek: u.startOfWeekIso(u.todayIso()) };
  });
  assert.equal(await page.locator('#coachEditingRangeFields').getAttribute('role'), 'group');
  assert.equal(await page.locator('[id^="coachAdd"]').count(), 0, 'Permanent add fields stay removed');
  for (const [id, value] of [['coachPlannerFrom', dates.start], ['coachPlannerTo', dates.end]]) {
    await ensureRange();
    await page.locator(`#${id}`).fill(value);
    await page.locator(`#${id}`).press('Tab');
  }
  await selectDay(dates.start);
  await page.locator('[data-method="dropdownPanel"]').click();
  await page.locator('#dropdownOpenSlots [data-planner-action="add-work-range"]').last().click();
  await page.locator('#coachWorkTimeStart').fill('09:47');
  await page.locator('#coachWorkTimeEnd').fill('11:12');
  await page.selectOption('#coachWorkTimeLocation', 'Zoom');
  await page.locator('#coachWorkTimeForm button[type="submit"]').click();
  assert.match(await page.locator('#dropdownOpenSlots').innerText(), /09:47–11:12/);
  const draft = await snapshot();
  for (const view of ['calendarPanel', 'dropdownPanel']) {
    await page.locator(`[data-method="${view}"]`).click();
    for (const [date, start, label] of [
      ['2026-11-18', '2026-11-16', '2026年11月16日—11月22日'],
      ['2026-12-06', '2026-11-30', '2026年11月30日—12月6日'],
      ['2027-01-01', '2026-12-28', '2026年12月28日—2027年1月3日'],
      ['2028-02-29', '2028-02-28', '2028年2月28日—3月5日'],
    ]) {
      await selectDay(date);
      await checkWeek(start, label);
      await trigger.click();
      assert.equal(await popup.locator(`[data-date="${start}"]`).getAttribute('aria-selected'), 'true');
      await page.keyboard.press('Escape');
      assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
    }
    await page.locator('#nextCalendarWeek').click();
    await checkWeek('2028-03-06');
    await page.locator('#previousCalendarWeek').click();
    await checkWeek('2028-02-28');
    await page.locator('#todayCalendarWeek').click();
    await checkWeek(dates.todayWeek);
    await trigger.click();
    assert.equal(await popup.locator('[data-date-month]').getAttribute('role'), 'combobox');
    const monthList = page.locator(`[id="${await popup.locator('[data-date-month]').getAttribute('aria-controls')}"]`);
    assert.equal(await monthList.locator('[role="option"][aria-selected="true"]').getAttribute('data-value'), String(Number(dates.todayWeek.slice(5, 7)) - 1));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await popup.locator('[data-date-action="confirm"]').click();
    await checkWeek(dates.todayWeek);
    await trigger.click();
    await ensureRange();
    await page.locator('#coachPlannerFromTrigger').click();
    assert.equal(await popup.isVisible(), false, 'Foundation and week pickers are mutually exclusive');
    await page.keyboard.press('Escape');
    await trigger.click();
    await page.locator('#nextCalendarWeek').click();
    assert.equal(await popup.isVisible(), false, 'Outside navigation closes picker');
    assert.equal(await snapshot(), draft, 'Navigation preserves drafts, scope, published data and booking week');
    await selectDay(dates.start);
    await checkWeek(dates.start);
    assert.equal(await page.locator('#coachEditingRangeFields').getAttribute('role'), 'group');
    assert.equal(await page.locator('[id^="coachAdd"]').count(), 0, 'Permanent add fields stay removed');
    await trigger.click();
    await page.screenshot({ path: path.join(output, `${view}-week.png`), fullPage: true });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#coachEditingRangeFields').getAttribute('role'), 'group');
    assert.equal(await page.locator('[id^="coachAdd"]').count(), 0, 'Permanent add fields stay removed');
  }
  assert.match(await page.locator('#dropdownOpenSlots').innerText(), /09:47–11:12/);
  assert.equal(await snapshot(), draft);
  assert.deepEqual(errors, []);
  const result = { passed: true, checks: 'range click, weekday/Sunday selection, cross month/year/leap day, previous/next/current week, picker reopen/keyboard/Escape/outside/one popup, both views, unsaved minute precision, foundation dates and scope, published schedule and booking week preservation', runtimeErrors: errors };
  await fs.writeFile(path.join(output, 'week-browser-result.json'), JSON.stringify(result, null, 2));
  console.log(result);
} finally {
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
