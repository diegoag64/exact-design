// Exercise the development launcher only against disposable source folders.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { sdk } from '../sdk.mjs';

const { chromium } = await import(resolve(sdk, 'node_modules/playwright-core/index.mjs'));
const temp = await mkdtemp(resolve(tmpdir(), 'studio projects-'));
const starter = resolve(temp, 'Starter'), hello = resolve(temp, 'Hello');
const read = dir => readFile(resolve(dir, 'app.contract'), 'utf8');
const port = process.env.DESIGN_PORT || '5773';
let child, browser;
try {
  await cp(resolve(sdk, 'apps/forma-starter'), starter, { recursive: true });
  await cp(resolve(sdk, 'apps/hello'), hello, { recursive: true });
  const before = await read(starter), other = await read(hello);
  child = spawn('bun', ['exact3/run.ts', '--project=' + starter, '--project=' + hello], {
    env: { ...process.env, DESIGN_PORT: port }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const links = [];
  const timer = setTimeout(() => child.kill(), 180000);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith('Editable project:')) links.push(new URL(line.split(' ').at(-1)));
      if (links.length === 2) break;
    }
  } finally {
    clearTimeout(timer);
  }
  assert.equal(links.length, 2, 'Expected setup links for both projects');
  const second = links[1].searchParams.get('connect');
  const routes = await (await fetch(second + '/routes.json')).json();
  assert.deepEqual(routes.routes, [{ name: 'Home', pattern: '/' }]);
  const version = async () => (await fetch(second + '/__dev/digest')).text();
  const original = await version();
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  links[0].searchParams.set('skip', '1');
  await page.goto(links[0].href);
  await page.getByTestId('edit-app').click();
  const frame = page.frameLocator('iframe[src*="__ed_frame="]').first();
  await frame.locator('#exact-inspect').waitFor({ state: 'attached' });
  const rows = frame.getByTestId('starter-rows');
  const plan = await rows.evaluate(el => {
    const box = el.getBoundingClientRect(), first = el.firstElementChild.getBoundingClientRect();
    window.__exactDesignPick(box.left + 5, first.bottom + 4);
    return window.exact.plan;
  });
  assert.match(await page.getByTestId('design-source').innerText(), /^app\.contract:\d+$/);
  const gap = page.getByLabel('Gap all', { exact: true });
  await gap.fill('23');
  await gap.press('Tab');
  await page.locator('[data-testid="apply-design"]:enabled').waitFor();
  assert.equal(await read(starter), before);
  await page.getByTestId('apply-design').click();
  await page.getByTestId('apply-design').waitFor({ state: 'hidden', timeout: 60000 });
  assert.equal(await read(starter), before.replace('gap=12', 'gap=23'));
  const owner = await (await rows.elementHandle()).ownerFrame();
  await owner.waitForFunction(old => window.exact?.plan && window.exact.plan !== old, plan, { timeout: 60000 });
  assert.equal(await rows.evaluate(el => getComputedStyle(el).gap), '23px');
  assert.equal(await read(hello), other);
  assert.equal(await version(), original);
  links[1].searchParams.set('skip', '1');
  const secondPage = await context.newPage();
  await secondPage.goto(links[1].href);
  await secondPage.getByTestId('edit-app').click();
  const home = secondPage.frameLocator('iframe[src*="__ed_frame="]').first();
  await home.locator('#exact-inspect').waitFor({ state: 'attached' });
  await home.getByText('Hello world', { exact: true }).evaluate(el => {
    const box = el.getBoundingClientRect();
    window.__exactDesignPick(box.left + 3, box.top + 3);
  });
  assert.match(await secondPage.getByTestId('design-source').innerText(), /^app\.contract:\d+$/);
  console.log('PASS external Exact3 draft, Apply and rebuild with an independent theme-free project');
} finally {
  await browser?.close();
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
  }
  await rm(temp, { recursive: true, force: true });
}
