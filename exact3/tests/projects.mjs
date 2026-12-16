// Exercise the development launcher only against disposable source folders.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { cli, sdk, target } from '../sdk.mjs';

const { chromium } = await import(resolve(sdk, 'node_modules/playwright-core/index.mjs'));
const temp = await mkdtemp(resolve(tmpdir(), 'studio projects-'));
const starter = resolve(temp, 'Starter'), hello = resolve(temp, 'Hello');
const read = dir => readFile(resolve(dir, 'app.contract'), 'utf8');
const port = process.env.DESIGN_PORT || '5773';
let child, context, dev;
async function startDev(cwd, port) {
  dev = spawn(cli, ['dev', 'web', '--port', String(port), '--no-interactive'], {
    cwd, env: { ...process.env, EXACT_ROOT: sdk, EXACT_TS_TOOLS_DIR: resolve(target, 'ts-tools') },
    stdio: ['ignore', 'inherit', 'pipe'],
  });
  const timer = setTimeout(() => dev.kill(), 60000);
  let origin;
  try {
    for await (const line of createInterface({ input: dev.stderr })) {
      if (line.startsWith('exact dev: serving ')) origin = new URL(line.split(' ').at(-1)).origin;
      if (line.startsWith('exact dev: built')) break;
    }
  } finally { clearTimeout(timer); }
  assert.ok(origin, 'Expected a running Exact3 dev server');
  dev.stderr.resume();
  return origin;
}
async function stop(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  const stopped = new Promise(resolve => proc.once('exit', resolve));
  proc.kill();
  await stopped;
}
async function startStudio() {
  child = spawn('bun', ['exact3/run.ts', '--project=' + hello], {
    env: { ...process.env, DESIGN_PORT: port }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let link;
  const timer = setTimeout(() => child.kill(), 180000);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith('Editable project:')) { link = new URL(line.split(' ').at(-1)); break; }
    }
  } finally {
    clearTimeout(timer);
  }
  child.stdout.resume();
  assert.ok(link);
  return link;
}
async function launch() {
  context = await chromium.launchPersistentContext(resolve(temp, 'profile'), {
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(15000);
}
try {
  await cp(resolve(sdk, 'apps/forma-starter'), starter, { recursive: true });
  await cp(resolve(sdk, 'apps/hello'), hello, { recursive: true });
  const source = resolve(starter, 'app.contract');
  await writeFile(source, (await read(starter)).replace('routes nav:', 'routes nav:\n  former "/former" render=build'));
  const before = await read(starter), other = await read(hello);
  const origin = await startDev(starter, 0);
  const link = await startStudio();
  const second = link.searchParams.get('connect');
  const routes = await (await fetch(second + '/routes.json')).json();
  assert.deepEqual(routes.routes, [{ name: 'Home', pattern: '/' }]);
  const version = async () => (await fetch(second + '/__dev/digest')).text();
  const original = await version();
  await launch();
  const page = await context.newPage();
  await page.goto(link.origin);
  const get = id => page.getByTestId(id);
  await get('project-connection').click();
  await get('menu-new-project').click();
  await get('project-name').fill('Starter');
  await get('project-url').fill(origin);
  await get('save-project').click();
  await get('onboarding-frame').locator('iframe').contentFrame().getByTestId('starter-rows').waitFor();
  await get('onboarding-loading').waitFor({ state: 'detached' });
  await get('onboarding-finish').click();
  await page.locator('[data-testid="canvas-stage"] iframe').first().contentFrame().getByTestId('starter-rows').waitFor();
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
  link.searchParams.set('skip', '1');
  const secondPage = await context.newPage();
  await secondPage.goto(link.href);
  const home = secondPage.frameLocator('iframe[src*="__ed_frame="]').first();
  await home.getByText('Hello world', { exact: true }).waitFor();
  await secondPage.getByTestId('edit-app').click();
  await home.locator('#exact-inspect').waitFor({ state: 'attached' });
  await home.getByText('Hello world', { exact: true }).evaluate(el => {
    const box = el.getBoundingClientRect();
    window.__exactDesignPick(box.left + 3, box.top + 3);
  });
  assert.match(await secondPage.getByTestId('design-source').innerText(), /^app\.contract:\d+$/);
  const helper = 'http://127.0.0.1:' + (Number(port) + 2);
  const post = async (path, body) => (await fetch(helper + path, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: link.origin }, body: JSON.stringify(body),
  })).json();
  // A server repeating a genuine run ID does not own the Exact listener.
  const revision = await (await fetch(origin + '/__exact_dev/version')).text();
  const imitation = createServer((req, res) => {
    res.setHeader('content-type', 'text/plain');
    res.end(revision);
  });
  await new Promise(resolve => imitation.listen(0, '127.0.0.1', resolve));
  try {
    const url = 'http://127.0.0.1:' + imitation.address().port;
    assert.equal((await post('/identify', { url })).state, 'unverified');
    assert.equal((await post('/design', { op: 'open', url, identity: '' })).ok, false);
  } finally {
    imitation.close();
  }
  const app = await post('/identify', { url: origin });
  assert.equal(app.state, 'verified');
  const session = await post('/design', { op: 'open', url: origin, identity: app.identity });
  assert.ok(session.ok);
  await stop(dev);
  const offline = await post('/design', { op: 'open', url: origin, identity: app.identity });
  assert.equal(offline.ok, false);
  assert.equal((await post('/identify', { url: origin })).state, 'offline');
  await startDev(hello, Number(new URL(origin).port));
  const replacement = await post('/identify', { url: origin });
  assert.equal(replacement.state, 'verified');
  assert.notEqual(replacement.identity, app.identity);
  const old = await post('/design', { op: 'open', url: origin, identity: app.identity });
  assert.equal(old.ok, false);
  assert.equal((await post('/design', { op: 'poll', session: session.session })).ok, false);
  assert.equal(await read(hello), other);
  // Both folders already have workspaces. Opening Hello on Starter's old port
  // must wait for a decision, even when the setup link skips onboarding.
  const moved = new URL(link);
  moved.searchParams.set('connect', origin);
  const setup = await context.newPage();
  await setup.goto(moved.href);
  const warning = setup.getByTestId('workspace-choice-message');
  assert.ok((await warning.innerText()).includes(origin));
  assert.match(await warning.innerText(), /Starter/);
  assert.equal(await setup.getByTestId('choice-new').innerText(), 'Open saved');
  await setup.getByTestId('choice-dismiss').click();
  await warning.waitFor({ state: 'hidden' });
  await setup.getByTestId('project-connection').click();
  assert.ok((await setup.getByTestId('project-1').innerText()).includes(new URL(second).host));
  await setup.goto(moved.href);
  await setup.getByTestId('choice-new').click();
  await warning.waitFor({ state: 'hidden' });
  await setup.getByTestId('project-connection').click();
  await setup.getByTestId('project-1').filter({ hasText: new URL(origin).host }).waitFor();
  assert.equal(await setup.getByTestId('project-2').count(), 0);
  console.log('PASS cancel and confirm a saved app moving onto another project’s port via setup link');
  console.log('PASS stopped server and same-port replacement invalidate the previous session');
  console.log('PASS external Exact3 draft, Apply and rebuild with an independent theme-free project');
  // A completely new Studio process and Chrome session share only the saved profile.
  await context.close();
  await stop(child);
  await stop(dev);
  assert.equal((await startStudio()).origin, link.origin);
  await launch();
  const reopened = context.pages()[0];
  // Wake the existing worker before navigating. Playwright can pause a cold
  // service worker while attaching to Chrome's first controlled navigation.
  const sessionCDP = await context.newCDPSession(reopened);
  await sessionCDP.send('ServiceWorker.enable');
  await sessionCDP.send('ServiceWorker.startWorker', { scopeURL: link.origin + '/' });
  await sessionCDP.detach();
  await reopened.goto(link.origin);
  const saved = id => reopened.getByTestId(id);
  assert.match(await saved('connection-message').innerText(), /isn’t running/);
  await saved('project-connection').click();
  await saved('project-1').filter({ hasText: new URL(origin).host }).waitFor();
  assert.equal(await saved('project-2').count(), 0);
  await writeFile(source, (await read(starter)).replace('former "/former"', 'current "/current"'));
  await startDev(starter, Number(new URL(origin).port));
  await saved('project-0').filter({ hasText: 'Starter' }).click();
  const restored = reopened.locator('[data-testid="canvas-stage"] iframe').first().contentFrame().getByTestId('starter-rows');
  await restored.waitFor();
  await saved('project-connection').click();
  await saved('menu-review-project').click();
  assert.match(await saved('layout-missing').innerText(), /former/);
  await reopened.getByRole('checkbox', { name: 'Add Current' }).click();
  await saved('fresh-layout').click();
  await saved('onboarding-finish').click();
  await saved('onboarding').waitFor({ state: 'detached' });
  await reopened.reload({ waitUntil: 'domcontentloaded' });
  await reopened.locator('[data-testid="canvas-stage"] iframe[src*="/current"]').first().contentFrame().getByTestId('starter-rows').waitFor();
  assert.equal(await reopened.locator('iframe[src*="/former"]').count(), 0);
  await restored.waitFor();
  await saved('project-connection').click();
  await saved('project-1').waitFor();
  assert.equal(await saved('project-2').count(), 0);
  console.log('PASS saved projects, offline recovery and fresh layout across Studio and browser restarts');
} finally {
  await context?.close();
  await stop(child);
  await stop(dev);
  await rm(temp, { recursive: true, force: true });
}
