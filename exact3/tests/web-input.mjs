import assert from 'node:assert/strict';
import { mountPublication } from './publication.mjs';

export async function emberInput(browser, origin, site) {
  const page = await browser.newPage({
    hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce', timezoneId: 'UTC',
  });
  try {
    if (site) await mountPublication(page, site);
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await page.goto(origin);
    const id = name => page.getByTestId(name);
    const tabs = page.getByRole('tab');
    const stops = () => tabs.evaluateAll(nodes => nodes.filter(n => n.tabIndex === 0).map(n => n.dataset.testid));
    await page.locator('[role="tablist"]:not([inert])').waitFor();
    assert.deepEqual(await stops(), ['tab-today']);
    await id('tab-today').focus();
    // Explore without activating. One Shift+Tab must leave the entire strip.
    await page.keyboard.press('End');
    assert.ok(await id('tab-profile').evaluate(el => el.matches(':focus')));
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.locator('[role="tablist"]:focus-within').count(), 0);
    await page.keyboard.press('Tab');
    assert.ok(await id('tab-today').evaluate(el => el.matches(':focus')), 'Tab returns to the selected screen');
    assert.deepEqual(await stops(), ['tab-today']);
    for (const [key, name] of [
      ['ArrowRight', 'diary'], ['End', 'profile'], ['Home', 'today'],
      ['ArrowLeft', 'profile'], ['ArrowRight', 'today'], ['ArrowRight', 'diary'],
    ]) {
      await page.keyboard.press(key);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.testid), 'tab-' + name, key);
      assert.deepEqual(await stops(), ['tab-' + name], key);
      assert.equal(await id('tab-today').getAttribute('aria-selected'), 'true');
    }
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/diary');
    const dialog = name => page.getByRole('dialog', { name, exact: true }).waitFor();
    await id('fab-diary').tap();
    await dialog('Add to Dinner');
    await id('meal-pick-breakfast').tap();
    await dialog('Add to Breakfast');
    await id('add-cancel').tap();
    await id('tab-activity').tap();
    await id('log-workout-inline').tap();
    await dialog('Log workout');
    await id('kind-cycle').tap();
    assert.equal(await id('kind-cycle').getAttribute('aria-checked'), 'true');
    await id('log-cancel').tap();
    await id('tab-today').tap();
    await id('add-dinner').tap();
    await id('food-pizza').tap();
    await id('remaining').filter({ hasText: '747' }).waitFor();
    assert.deepEqual(await stops(), ['tab-today']);
  } finally {
    await page.close();
  }
}

export async function studioTouch(browser, studio, ember) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    await page.goto(studio + '/?connect=' + ember + '&name=Ember&viewports=Phone&show=Today&skip=1');
    await page.getByTestId('edit-app').tap();
    await page.getByTestId('element-0').tap();
    assert.match(await page.getByTestId('design-source').innerText(), /app\.contract:\d+/);
  } finally {
    await page.close();
  }
}
