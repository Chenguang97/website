import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createDevServer } from '../server/dev-server.mjs';

// Run with an installed Playwright module and a headless browser; never attach to a live profile.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.DATE_PICKER_EVIDENCE || '/private/tmp/website-base-date-picker-evidence';
await fs.mkdir(output, { recursive: true });
const server = createDevServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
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
const field = async (id, value) => { if (id.startsWith('coachPlanner')) await ensureRange(); await page.locator(`#${id}`).fill(value); await page.locator(`#${id}`).press('Tab'); };
const scope = () => page.evaluate(async () => (await import('/js/coach/availability/planner-state.js')).getPlanningScope());
const snapshot = () => page.evaluate(async () => {
  const { readScheduleState } = await import('/js/core/state.js');
  const state = readScheduleState();
  return JSON.stringify({ slots: state.slots, scheduling: state.scheduling, publishedSlots: state.publishedSlots, publishedScheduling: state.publishedScheduling, bookings: state.bookingRequests });
});
try {
  await page.goto(`${origin}/coach/`);
  await page.locator('[data-coach-panel="availabilityPanel"]').click();
  assert.equal(await page.locator('#coachEditingRangeFields').getAttribute('role'), 'group');
  assert.equal(await page.locator('[id^="coachAdd"]').count(), 0, 'Permanent add form is removed');
  await ensureRange();
  const dates = await page.evaluate(async () => {
    const u = await import('/js/core/utils-data.js');
    const start = u.startOfWeekIso(u.addDaysIso(u.todayIso(), 14));
    return { start, end: u.addDaysIso(start, 6), later: u.addDaysIso(start, 8), earlier: u.addDaysIso(start, -1) };
  });
  await field('coachPlannerFrom', dates.start);
  await field('coachPlannerTo', dates.end);
  await page.locator('#availabilityWeekTrigger').click();
  const weekPopup = page.locator('#availabilityWeekPopover');
  await chooseMenu(weekPopup, 'year', dates.start.slice(0, 4));
  await chooseMenu(weekPopup, 'month', String(Number(dates.start.slice(5, 7)) - 1), { keyboard: true });
  await weekPopup.locator(`[data-date="${dates.start}"]`).click();
  await weekPopup.locator('[data-date-action="confirm"]').click();
  await page.locator('[data-method="dropdownPanel"]').click();
  // A real unsaved edit, including minute precision, must survive picker use and view switches.
  await page.locator('#dropdownOpenSlots [data-planner-action="add-work-range"]').last().click();
  await field('coachWorkTimeStart', '09:47');
  await field('coachWorkTimeEnd', '11:12');
  await page.selectOption('#coachWorkTimeLocation', 'Zoom');
  await page.locator('#coachWorkTimeForm button[type="submit"]').click();
  assert.match(await page.locator('#dropdownOpenSlots').innerText(), /09:47–11:12/);
  const draft = await snapshot();
  const from = page.locator('#coachPlannerFrom');
  const to = page.locator('#coachPlannerTo');
  for (const view of ['calendarPanel', 'dropdownPanel']) {
    console.log('Checking view', view);
    await page.locator(`[data-method="${view}"]`).click();
    for (const suffix of ['From', 'To']) {
      console.log('Checking field', suffix);
      const input = page.locator(`#coachPlanner${suffix}`);
      const trigger = page.locator(`#coachPlanner${suffix}Trigger`);
      const popup = page.locator(`#coachPlanner${suffix}Popover`);
      await ensureRange();
      await input.click();
      assert.equal(await popup.isVisible(), true, `${view}/${suffix}: input click survives document click`);
      assert.equal(await input.evaluate(node => node === document.activeElement), true, 'Typing remains available after input click');
      const selected = suffix === 'From' ? dates.start : dates.end;
      await popup.locator('[data-date-action="next-month"]').click();
      assert.equal(await popup.isVisible(), true, 'Internal month navigation keeps popup open');
      await chooseMenu(popup, 'year', selected.slice(0, 4));
      await chooseMenu(popup, 'month', String(Number(selected.slice(5, 7)) - 1), { keyboard: true });
      await popup.locator(`[data-date="${selected}"]`).click();
      assert.equal(await input.inputValue(), selected);
      assert.equal(await popup.isVisible(), false);
      assert.equal((await scope())[suffix === 'From' ? 'start' : 'end'], selected, 'Selection updates shared draft scope');
      await trigger.click();
      assert.equal(await popup.isVisible(), true, 'Icon opens picker');
      await page.locator('#openCoachScheduler').click();
      assert.equal(await popup.isVisible(), false, 'Outside interaction closes picker');
      assert.equal(await page.locator('#openCoachScheduler').evaluate(node => node === document.activeElement), true, 'Outside focus is not stolen');
      await input.press('Alt+ArrowDown');
      assert.equal(await popup.isVisible(), true);
      assert.equal(await popup.locator('[data-date]:focus').count(), 1, 'Keyboard open focuses a day');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      assert.equal(await popup.isVisible(), false, 'Keyboard selects a day');
      await field(`coachPlanner${suffix}`, selected);
      await trigger.click();
      const yearMenu = popup.locator('[data-date-year]');
      await yearMenu.press('Enter');
      assert.equal(await yearMenu.getAttribute('aria-expanded'), 'true');
      await yearMenu.press('Escape');
      assert.equal(await yearMenu.getAttribute('aria-expanded'), 'false');
      assert.equal(await popup.isVisible(), true, 'First Escape closes only the year list');
      assert.equal(await yearMenu.evaluate(node => node === document.activeElement), true);
      await yearMenu.press('Escape');
      assert.equal(await popup.isVisible(), false, 'Second Escape closes the parent date picker');
      assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
      await ensureRange();
      await input.click();
      for (let step = 0; step < 12 && await popup.isVisible(); step++) await page.keyboard.press('Tab');
      assert.equal(await popup.isVisible(), false, 'Tab out closes popup');
    }
    assert.equal(await snapshot(), draft, 'View/picker actions preserve unsaved schedule, published data and booking state');
    await ensureRange();
    await to.click();
    const popup = page.locator('#coachPlannerToPopover');
    // The end date can fall in the next year (late December runs); pick the start's year first.
    await chooseMenu(popup, 'year', dates.start.slice(0, 4));
    await chooseMenu(popup, 'month', String(Number(dates.start.slice(5, 7)) - 1), { keyboard: true });
    assert.equal(await popup.locator(`[data-date="${dates.earlier}"]`).isDisabled(), true);
    await chooseMenu(popup, 'year', String(Number(dates.start.slice(0, 4)) + 1));
    await chooseMenu(popup, 'month', '0', { keyboard: true });
    await chooseMenu(popup, 'year', dates.start.slice(0, 4));
    assert.equal(await popup.locator('[data-date]:not(:disabled)').count() > 0, true, 'Returning to boundary year shows an allowed month');
    await page.screenshot({ path: path.join(output, `${view}.png`), fullPage: true });
    await page.keyboard.press('Escape');
  }
  const valid = await scope();
  for (const invalid of ['2027-02-30', '2027-2-03', '', dates.earlier]) {
    await ensureRange();
    await to.fill(invalid);
    assert.equal(await to.evaluate(node => node.checkValidity()), false, `Invalid typed end ${invalid}`);
    assert.deepEqual(await scope(), valid, 'Invalid input retains last valid shared scope');
    await to.press('Tab');
  }
  await field('coachPlannerTo', dates.end);
  await ensureRange();
  await from.fill('2027-02-30');
  assert.equal(await from.evaluate(node => node.checkValidity()), false);
  await field('coachPlannerFrom', dates.start);
  await field('coachPlannerFrom', dates.later);
  assert.equal(await to.inputValue(), dates.later, 'Typed start advancement synchronizes end');
  await field('coachPlannerFrom', dates.start);
  await field('coachPlannerTo', dates.end);
  await ensureRange();
  await from.click();
  await chooseMenu(page.locator('#coachPlannerFromPopover'), 'year', dates.later.slice(0, 4));
  await chooseMenu(page.locator('#coachPlannerFromPopover'), 'month', String(Number(dates.later.slice(5, 7)) - 1), { keyboard: true });
  await page.locator(`#coachPlannerFromPopover [data-date="${dates.later}"]`).click();
  assert.equal(await to.inputValue(), dates.later, 'Calendar start advancement synchronizes end');
  assert.equal((await scope()).end, dates.later);
  await ensureRange();
  await to.click();
  await ensureRange();
  await from.click();
  assert.equal(await page.locator('#coachPlannerToPopover').isVisible(), false, 'Only one picker opens at a time');
  assert.equal(await page.locator('#coachPlannerFromPopover').isVisible(), true);
  await page.keyboard.press('Escape');
  // The range is the weekly rule's validity period (a real draft field), so a
  // changed range is a draft change; returning to the original range must
  // restore the exact draft with no leftover template split.
  await field('coachPlannerFrom', dates.start);
  await field('coachPlannerTo', dates.end);
  assert.equal(await snapshot(), draft, 'Returning to the original range restores the exact unsaved draft');
  await page.locator('[data-coach-panel="bookingsPanel"]').click();
  const bookingWeek = await page.locator('#exceptionCalendarWeekStart').inputValue();
  await page.locator('#coachScheduleDateTrigger').click();
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), true, 'Existing booking picker remains compatible');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), true, 'Keyboard day selection waits for confirmation');
  assert.equal(await page.locator('#exceptionCalendarWeekStart').inputValue(), bookingWeek);
  await page.locator('#coachScheduleDatePopover [data-date-action="confirm"]').click();
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), false);
  await page.locator('#coachScheduleDateTrigger').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), false);
  await page.locator('#coachScheduleDateTrigger').click();
  await page.mouse.click(5, 5);
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), false, 'Background click closes booking picker');
  assert.equal(await page.locator('#coachScheduleDateTrigger').evaluate(node => node === document.activeElement), true, 'Background click restores booking trigger focus');
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'datePickerExternalFocusTest';
    input.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;width:120px;height:30px';
    document.body.append(input);
  });
  await page.locator('#coachScheduleDateTrigger').click();
  await page.locator('#datePickerExternalFocusTest').click();
  assert.equal(await page.locator('#coachScheduleDatePopover').isVisible(), false);
  assert.equal(await page.locator('#datePickerExternalFocusTest').evaluate(node => node === document.activeElement), true, 'Real outside input keeps focus');
  await page.locator('#datePickerExternalFocusTest').fill('typing outside the calendar');
  await page.locator('#datePickerExternalFocusTest').evaluate(node => node.remove());
  assert.equal(await snapshot(), draft, 'Booking date navigation does not change scheduling data');
  assert.deepEqual(errors, []);
  const result = { passed: true, views: ['calendarPanel', 'dropdownPanel'], checks: 'input/icon, internal navigation, selection/shared scope, min bound, typed invalid dates, end synchronization, keyboard, external focus, one popup, unsaved minute-exact schedule and published data preservation', runtimeErrors: errors };
  await fs.writeFile(path.join(output, 'browser-result.json'), JSON.stringify(result, null, 2));
  console.log(result);
} finally {
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
