// Read-only comparison with already-running reference apps. Each capture uses
// fresh storage, the same clock, reduced motion and a 1x device scale.
import { mountPublication, publishedOrigin } from './tests/publication.mjs';
import { resolve } from 'node:path';
import { sdk } from './sdk.mjs';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(resolve(sdk, 'node_modules/playwright-core/index.mjs'));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
});
const site = process.env.EMBER_SITE;
const out = resolve('.exact/exact3-visuals', site ? 'published' : '');
const pairs = [
  ['studio', '/', 'zoom', 1440, 900, 'light'],
  ['studio-dark', '/', 'zoom', 1440, 900, 'dark'],
  ['studio-narrow', '/', 'zoom', 900, 800, 'light'],
  ['studio-layer', '/', 'layer-title', 1440, 900, 'light'],
  ['studio-connected', '/', 'edit-app', 1440, 900, 'light'],
  ['studio-connected-dark', '/', 'edit-app', 1440, 900, 'dark'],
  ['studio-onboarding', '/', 'onboarding-frame', 1440, 900, 'light'],
  ['studio-preview', '/', 'edit-app', 1440, 900, 'light'],
  ['today', '/', 'water-more', 1440, 900, 'light'],
  ['phone', '/', 'water-more', 390, 844, 'light'],
  ['dark', '/', 'water-more', 390, 844, 'dark'],
  ['diary', '/diary', 'diary-kcal', 390, 844, 'light'],
  ['activity', '/activity', 'activity-steps', 1440, 900, 'dark'],
  ['profile', '/profile', 'profile-name', 390, 844, 'light'],
  ['welcome', '/welcome', 'get-started', 390, 844, 'light'],
  ['goal', '/onboarding', 'ob-name', 390, 844, 'light'],
  ['tablet', '/', 'water-more', 834, 1112, 'light'],
  ['activity-phone', '/activity', 'activity-steps', 390, 844, 'light'],
  ['workout', '/activity/log', 'save-workout', 390, 844, 'dark'],
  ['body', '/onboarding/body', 'ob-weight', 390, 844, 'light'],
  ['plan', '/onboarding/plan', 'plan-kcal', 390, 844, 'light'],
  ['food', '/diary/add', 'food-search', 390, 844, 'light'],
  ['food-desktop', '/diary/add', 'food-search', 1440, 900, 'light'],
  ['workout-desktop', '/activity/log', 'save-workout', 1280, 720, 'dark'],
];
// Keep cold arrival captures too. The two hosts give initial focus to
// different elements, but the first keyboard stop should be the same.
for (const [name, route, id, width, height, theme] of pairs.slice()) {
  if (route === '/diary/add' || route === '/activity/log')
    pairs.push([name + '-keyboard', route, id, width, height, theme]);
}
async function compare(images) {
  const canvas = document.createElement('canvas');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const ctx = canvas.getContext('2d');
  const [a, b] = await Promise.all(
    images.map(async (src) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + src;
      await image.decode();
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    }),
  );
  let delta = 0,
    different = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    delta += d;
    if (d > 8) different++;
  }
  const pixels = a.length / 4;
  return { different, changedPercent: ((100 * different) / pixels).toFixed(3), meanDelta: (delta / pixels).toFixed(3) };
}
try {
  await mkdir(out, { recursive: true });
  for (const [name, route, id, width, height, colorScheme] of pairs) {
    const studio = name.startsWith('studio');
    if (site && studio) continue;
    if (process.env.CASE && !new RegExp(process.env.CASE).test(name)) continue;
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme,
      reducedMotion: 'reduce',
      timezoneId: 'America/New_York',
    });
    try {
      const images = [];
      await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
      for (const [label, base] of [
        ['reference', 5173],
        ['exact3', Number(process.env.DESIGN_PORT ?? 5273)],
      ]) {
        const port = studio ? base : base + 1;
        const published = site && label === 'exact3';
        if (published) await mountPublication(page, site);
        const onboarding = name === 'studio-onboarding';
        const connected = name.startsWith('studio-connected') || name === 'studio-preview' || onboarding;
        const setup = connected ? '?connect=http://127.0.0.1:' + (base + 1) + '&name=Ember&viewports=Phone&show=Today' + (onboarding ? '' : '&skip=1') : '';
        await page.goto((published ? publishedOrigin : 'http://127.0.0.1:' + port) + route + setup);
        await page.getByTestId(id).first().waitFor({ timeout: 15000 });
        if (onboarding) {
          const frame = page.locator('iframe[title="Preview of Today"]').first().contentFrame();
          await frame.getByTestId('water-count').first().waitFor({ timeout: 15000 });
          await page.getByTestId('onboarding-loading').waitFor({ state: 'detached' });
        } else if (connected) {
          const frame = page.locator('iframe[title="Live app preview"]').first().contentFrame();
          await frame.getByTestId('water-count').first().waitFor({ timeout: 15000 });
          await page.getByTestId('canvas-loading').waitFor({ state: 'detached', timeout: 15000 });
        }
        if (name === 'studio-preview') {
          await page.getByTestId('preview').click();
          await page.mouse.move(0, 0);
          const frame = page.getByTestId('live-screen').locator('iframe').contentFrame();
          await frame.getByTestId('water-count').first().waitFor({ timeout: 15000 });
        }
        if (name === 'studio-layer') {
          await page.getByTestId(id).click();
          await page.getByTestId('text-content').waitFor();
        }
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(600);
        if (name.endsWith('-keyboard')) {
          await page.keyboard.press('Tab');
          const close = route === '/diary/add' ? 'add-cancel' : 'log-cancel';
          await page.locator(`[data-testid="${close}"]:focus-visible`).waitFor({ timeout: 3000 });
        }
        const path = resolve(out, name + '-' + label + '.png');
        images.push((await page.screenshot({ path, animations: 'disabled' })).toString('base64'));
      }
      console.log(name, await page.evaluate(compare, images));
    } catch (error) {
      console.error(name, error.message);
      process.exitCode = 1;
    } finally {
      await page.context().close();
    }
  }
} finally {
  await browser.close();
}
