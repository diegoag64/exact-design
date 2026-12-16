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
    const sheetIcon = () => page.getByTestId('sheet-icon').evaluate((tile) => ({
      background: getComputedStyle(tile).backgroundColor,
      path: tile.querySelector('svg path')?.getAttribute('d'),
      mask: decodeURIComponent(getComputedStyle(tile.querySelector('svg')).maskImage),
    }));
    const iconPath = (id) => page.getByTestId(id).locator('svg path').first().getAttribute('d');
    const dinner = await sheetIcon();
    assert.ok(dinner.path);
    assert.ok(dinner.mask.includes(dinner.path));
    assert.equal(await iconPath('meal-pick-dinner'), dinner.path);
    assert.equal(dinner.background, 'rgb(235, 233, 255)');
    await page.getByTestId('meal-pick-breakfast').click();
    const breakfast = await sheetIcon();
    assert.ok(breakfast.path);
    assert.equal(await iconPath('meal-pick-breakfast'), breakfast.path);
    assert.notEqual(breakfast.path, dinner.path);
    assert.ok(breakfast.mask.includes(breakfast.path));
    assert.equal(breakfast.background, 'rgb(253, 241, 216)');
    await page.getByTestId('meal-pick-dinner').click();
    assert.deepEqual(await sheetIcon(), dinner);
    await page.emulateMedia({ forcedColors: 'active' });
    assert.equal((await sheetIcon()).mask, 'none');
    assert.equal(await page.getByTestId('sheet-icon').locator('svg path').evaluate(path => getComputedStyle(path).opacity), '1');
    await page.emulateMedia({ forcedColors: 'none' });
    // The tile and the Add button are separate icons in each library row.
    const foodPath = (id) => page.getByTestId('food-' + id).evaluate((button) =>
      button.parentElement.firstElementChild.querySelector('svg path')?.getAttribute('d'));
    const drink = await foodPath('shake');
    const pizza = await foodPath('pizza');
    assert.ok(drink);
    assert.equal(await foodPath('juice'), drink);
    assert.ok(pizza);
    assert.notEqual(pizza, drink);
    await page.getByTestId('food-pizza').first().click();
    await checkEnergy(1799);
    assert.equal(await proteinPercent(), Math.round(100 * (63 + 22) / 148));
    await page.getByTestId('tab-activity').click();
    const chart = page.getByTestId('hourly');
    for (const [width, height] of [[390, 844], [1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction((wide) => {
        const tabs = document.querySelector('[role=tablist]');
        return getComputedStyle(tabs).flexDirection === (wide ? 'column' : 'row');
      }, width >= 900);
      await chart.getByText('12 AM', { exact: true }).waitFor();
      assert.equal(await chart.locator('[style*="%px"]').count(), 0);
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
    await page.getByTestId('log-workout').click();
    const strength = await iconPath('kind-strength');
    assert.notEqual(strength, await iconPath('kind-cycle'));
    for (const kind of ['strength', 'cycle']) {
      await page.getByTestId('kind-' + kind).click();
      assert.equal((await sheetIcon()).path, await iconPath('kind-' + kind));
    }
    // Build strength and the strength workout share the barbell artwork.
    await page.goto(publishedOrigin + '/onboarding');
    assert.equal(await iconPath('goal-gain'), strength);
    assert.notEqual(await iconPath('goal-lose'), strength);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
}
