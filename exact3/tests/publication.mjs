import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

export const publishedOrigin = 'https://ember.test';

// Serve the publisher's bytes as-is on a private secure origin. Resolve both
// extensionless history URLs and directory URLs to their route documents.
export async function mountPublication(page, directory) {
  const root = resolve(directory);
  await page.route(publishedOrigin + '/**', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    let file = resolve(root, '.' + path);
    if (file !== root && !file.startsWith(root + sep)) return route.abort();
    const info = await stat(file).catch(() => null);
    if (!info) return route.fulfill({ status: 404, body: '' });
    if (info.isDirectory()) file = resolve(file, 'index.html');
    return route.fulfill({ path: file });
  });
}

// Assert the visuals that can disappear without breaking the surrounding text.
export async function checkGraphics(browser, site) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    timezoneId: 'America/New_York',
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  try {
    await mountPublication(page, site);
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await page.goto(publishedOrigin);
    const checkEnergy = async (eaten) => {
      await page.waitForFunction((kcal) => {
        const arc = document.querySelector('[data-testid="energy"] circle[stroke-dashoffset]');
        return arc && Math.abs(Number(arc.getAttribute('stroke-dashoffset')) - 100 * (1 - kcal / 2546)) < 0.001;
      }, eaten);
    };
    const protein = page.getByTestId('progress-Protein').first();
    const proteinPercent = () => protein.evaluate((track) => {
      const fill = track.firstElementChild;
      return Math.round(100 * fill.getBoundingClientRect().width / track.getBoundingClientRect().width);
    });
    await checkEnergy(1259);
    assert.equal(await proteinPercent(), Math.round(100 * 63 / 148));
    await page.getByTestId('add-dinner').first().click();
    const mealIcon = () => page.getByTestId('sheet-icon').evaluate((tile) => ({
      background: getComputedStyle(tile).backgroundColor,
      path: tile.querySelector('svg path')?.getAttribute('d'),
    }));
    const dinner = await mealIcon();
    assert.ok(dinner.path);
    assert.equal(dinner.background, 'rgb(235, 233, 255)');
    await page.getByTestId('meal-pick-breakfast').click();
    const breakfast = await mealIcon();
    assert.ok(breakfast.path);
    assert.notEqual(breakfast.path, dinner.path);
    assert.equal(breakfast.background, 'rgb(253, 241, 216)');
    await page.getByTestId('meal-pick-dinner').click();
    assert.deepEqual(await mealIcon(), dinner);
    await page.getByTestId('food-pizza').first().click();
    await checkEnergy(1799);
    assert.equal(await proteinPercent(), Math.round(100 * (63 + 22) / 148));
    await page.getByTestId('tab-activity').click();
    const chart = page.getByTestId('hourly').first();
    for (const [width, height] of [[390, 844], [1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction((wide) => {
        const tabs = document.querySelector('[role=tablist]');
        return getComputedStyle(tabs).flexDirection === (wide ? 'column' : 'row');
      }, width >= 900);
      await chart.getByText('12 AM', { exact: true }).waitFor();
      const heights = await chart.locator('[data-stagger]').evaluateAll((bars) => bars.map((bar) => bar.offsetHeight));
      assert.equal(heights.length, 24);
      assert.equal(heights[0], 4);
      assert.equal(heights[7], 120);
      assert.ok(heights[12] > heights[0] && heights[12] < heights[7]);
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => {
      const bar = document.querySelector('[data-testid="hourly"] [data-stagger="140"]');
      return bar && getComputedStyle(bar).animationName === 'lift' && getComputedStyle(bar).animationDelay === '0.14s';
    });
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
}
