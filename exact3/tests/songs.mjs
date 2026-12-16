// Exercise the development launcher only against disposable source folders.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { sdk } from '../sdk.mjs';

const { chromium, webkit } = await import(resolve(sdk, 'node_modules/playwright-core/index.mjs'));
const temp = await mkdtemp(resolve(tmpdir(), 'studio projects-'));
const songs = resolve(temp, 'Songs'),
  port = process.env.DESIGN_PORT || '5984';
let child, context;
async function stop(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  const stopped = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill();
  await stopped;
}
async function startStudio() {
  child = spawn('bun', ['exact3/run.ts', '--project=' + songs], {
    env: { ...process.env, EXACT_DESIGN_APPS: songs, DESIGN_PORT: port },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let link;
  const timer = setTimeout(() => child.kill(), 180000);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith('Editable project:')) {
        link = new URL(line.split(' ').at(-1));
        break;
      }
    }
  } finally {
    clearTimeout(timer);
  }
  child.stdout.resume();
  assert.ok(link);
  return link;
}
async function launch() {
  const engine = process.env.EXACT3_WEBKIT === '1' ? webkit : chromium;
  context = await engine.launchPersistentContext(resolve(temp, 'profile'), {
    channel:
      engine === webkit
        ? undefined
        : process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(15000);
}
try {
  await cp(resolve('exact3/tests/songs'), songs, { recursive: true });
  const link = await startStudio();
  await launch();
  const page = await context.newPage();
  await page.goto(link.href);
  await page.getByTestId('onboarding-finish').waitFor();
  await page.getByTestId('onboarding-loading').waitFor({ state: 'detached' });
  await page.getByText('Fixtures', { exact: true }).first().waitFor();
  await page.getByText('Live', { exact: true }).first().waitFor();
  await page.getByRole('checkbox', { name: 'Add Library', exact: true }).click();
  await page.getByTestId('onboarding-finish').click();
  const canvas = page.locator('iframe[src*="__ed_canvas=1"]');
  const discover = canvas.first();
  async function sample(rows) {
    const list = page.locator(`iframe[src*="__ed_rows=${rows}"]`).first().contentFrame().getByTestId('songs');
    await list.waitFor();
    const frame = await (await list.elementHandle()).ownerFrame();
    await frame.waitForFunction(
      (n) => {
        const list = document.querySelector('[data-testid=songs]');
        const last = list?.querySelector(`[aria-posinset="${n}"]`);
        return list?.clientHeight === 112 * n && last && last.getBoundingClientRect().bottom <= innerHeight;
      },
      rows,
    );
    if (rows < 20) assert.match(await frame.getByTestId('count').innerText(), /20$/);
    return frame;
  }
  await sample(5);
  for (let i = 1; i < 3; i++) {
    const list = canvas.nth(i).contentFrame().getByTestId('songs');
    await list.locator('[aria-posinset="5"]').waitFor({ state: 'attached' });
    assert.equal(await list.evaluate((el) => el.clientHeight), 560);
  }
  const select = page.getByTestId('list-rows');
  await select.selectOption('0');
  const all = page.locator('iframe[src*="__ed_rows=0"]').first().contentFrame();
  await all.getByTestId('song-19').waitFor({ state: 'attached' });
  assert.equal(await all.getByTestId('songs').getAttribute('data-ed-list-sample'), null);
  await select.selectOption('20');
  await sample(20);
  await select.selectOption('10');
  await sample(10);
  await page.reload();
  const phone = await sample(10);
  assert.equal(await discover.getAttribute('src').then((url) => new URL(url).searchParams.get('__ed_rows')), '10');
  await phone.getByTestId('song-0').evaluate(async (row) => {
    const img = new Image();
    img.src =
      'data:image/svg+xml,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="180"/>');
    await img.decode();
    row.closest('[data-testid=songs]').before(img);
  });
  await phone.waitForFunction(
    () => document.querySelector('[data-testid=songs]').clientHeight === 1120 && innerHeight >= 1300,
  );
  const boxes = await canvas.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  assert.ok(boxes[0].bottom < boxes[3].top);
  assert.equal(
    await phone
      .getByTestId('song-0')
      .evaluate((row) => row.scrollWidth <= row.clientWidth && row.scrollHeight <= row.clientHeight),
    true,
  );
  await phone.getByText('No cover').waitFor();
  assert.equal(await phone.getByTestId('count').innerText(), 'Discover · 20');
  console.log('PASS Auto height, late artwork, adjacent frames and saved sample');
  const scenarios = {
    unpaired: 'No headset paired',
    loading: 'Loading songs…',
    populated: 'Night train',
    empty: 'No songs yet',
    unreachable: 'Headset unreachable',
    search: 'No matches',
    Live: 'No headset paired',
  };
  for (const [state, expected] of Object.entries(scenarios)) {
    const selector =
      state === 'Live' ? 'iframe[src*="/library?__ed_frame="]' : `iframe[src*="__ed_state=${state}&"]`;
    const widths = [];
    for (let i = 0; i < 3; i++) {
      const library = page.locator(selector).nth(i).contentFrame();
      await library.getByText(expected, { exact: true }).waitFor();
      const item = library.getByTestId('scenario');
      assert.equal(await item.innerText(), state);
      widths.push(await item.evaluate(() => innerWidth));
    }
    assert.deepEqual(
      widths.sort((a, b) => a - b),
      [390, 768, 1440],
    );
  }
  const populated = page.locator('iframe[src*="__ed_state=populated"]').first().contentFrame();
  // Songs inlines its JS. Use the publisher's JSON to exercise the real
  // asset list and check that a lookalike service path stays blocked.
  const scenario = populated.getByTestId('scenario');
  assert.equal(await scenario.evaluate(async () => (await fetch('/provenance.json')).ok), true);
  await assert.rejects(scenario.evaluate(() => fetch('/device/songs.json')), /Unmatched preview request blocked/);
  for (const [action, message] of [
    ['send', 'Sent'],
    ['delete', 'Deleted'],
  ]) {
    await populated.getByTestId(action).evaluate((el) => el.click());
    await populated.getByText(message, { exact: true }).waitFor();
    assert.equal(
      await populated.getByTestId(action).evaluate(
        async (el, method) => {
          try {
            await fetch('/device/songs', { method });
            return false;
          } catch (e) {
            return e.message.includes('Unmatched preview request blocked');
          }
        },
        action === 'send' ? 'POST' : 'DELETE',
      ),
      true,
    );
  }
  console.log('PASS simulated Library and live route across three devices after reload');
  await page.getByRole('button', { name: 'Discover, Phone' }).click();
  await page.getByTestId('preview').click();
  const full = page.locator('iframe[src*="__ed_canvas=0"]').first().contentFrame();
  assert.equal(await full.getByTestId('songs').evaluate((el) => el.clientHeight), 600);
  await full.getByTestId('songs').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await full.getByText('Discover · 40').waitFor();
  console.log('PASS unsampled Preview scrolls to the next page');
} finally {
  await context?.close();
  await stop(child);
  await rm(temp, { recursive: true, force: true });
}
