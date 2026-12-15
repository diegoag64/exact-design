import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { probe } from './tests/studio-probes.mjs';
import { publishedCanvas, sharedControls, studioSettings } from './tests/published-preview.mjs';
import { cli } from './sdk.mjs';
import { checkGraphics, mountPublication, publishedOrigin } from './tests/publication.mjs';
import { studioData } from './tests/studio-data.mjs';
import { checkTarget, studioChat, studioInteractions, emberInteractions, emberRadios } from './tests/interactions.mjs';
import { publishedData, sharedJournal, storageMigration } from './tests/ember-data.mjs';
import { setupFocus, setupPreview, emberInput, studioPreviewFocus, studioShortcuts, studioTouch } from './tests/web-input.mjs';
import { journalStartup, startup } from './tests/startup.mjs';

const { chromium, webkit } = await import(resolve(process.env.EXACT_ROOT, 'node_modules/playwright-core/index.mjs'));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
});
const [studio, ember, helper, fixture, unconnected] = process.argv.slice(2);
let site = process.env.EMBER_SITE;
let temp;
const matches = (name) => !process.env.CASE || new RegExp(process.env.CASE).test(name);
let failures = 0,
  passed = 0;
async function run(origin, body) {
  const lines = body
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('//'));
  const config = (key) => lines.find((s) => s.startsWith(key + ' '))?.slice(key.length + 1);
  const [width, height] = (config('size') || '1440x900').split('x').map(Number);
  const page = await browser.newPage({
    viewport: { width, height },
    timezoneId: JSON.parse(config('time-zone') || '"UTC"'),
    reducedMotion: config('prefer') ? 'reduce' : 'no-preference',
  });
  if (origin === publishedOrigin) await mountPublication(page, await publication());
  const errors = [];
  const simulated =
    lines.some((s) => /^clock \+\d+$/.test(s)) &&
    !lines.some((s) => s.endsWith(' real') || s.startsWith('request '));
  if (simulated) {
    const time = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(+time + 1000));
  }
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  const lookup = (id) => page.getByTestId(id).first();
  const pending = new Set();
  page.on('request', (req) => {
    if (req.url().startsWith(studio + '/_studio/')) pending.add(req);
  });
  for (const event of ['requestfinished', 'requestfailed']) page.on(event, req => pending.delete(req));
  const settle = async () => {
    const deadline = Date.now() + 6000;
    do {
      if (simulated) await page.waitForTimeout(25);
      else await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
      assert.ok(Date.now() < deadline, 'Studio data did not settle');
    } while (pending.size);
  };
  const expectState = async (path, op, rhs, timeout = 3000) => {
    const other = rhs.startsWith('state ') ? probe(rhs.slice(6)) : null;
    const value = other ? null : String(JSON.parse(rhs));
    const deadline = Date.now() + timeout;
    for (;;) {
      const [actual, expected] = await page.getByTestId('editor').evaluate((el, [attr, other, value]) =>
        [el.getAttribute(attr), other ? el.getAttribute(other) : value], [probe(path), other, value]);
      assert.ok(actual !== null && expected !== null, 'Missing Studio probe ' + path);
      if (op === '>=' ? Number(actual) >= Number(expected) : op === '!=' ? actual !== expected : actual === expected) return;
      assert.ok(Date.now() < deadline, path + ' is ' + JSON.stringify(actual) + ', expected ' + op + ' ' + expected);
      await page.waitForTimeout(40);
    }
  };
  let step = '';
  try {
    if (config('epoch')) await page.clock.setFixedTime(new Date(JSON.parse(config('epoch'))));
    let started = false;
    for (const line of lines) {
      step = line;
      if (/^(size|epoch|time-zone|at|prefer) /.test(line)) continue;
      if (line.startsWith('request ')) {
        const [, method, url, data] = line.match(/^request (\w+) "([^"]+)"(?: (.*))?$/);
        assert.ok([fixture, helper].includes(new URL(url).origin));
        const res = await page.request.fetch(url, { method, data: data ? JSON.parse(data) : undefined });
        assert.ok(res.ok(), await res.text());
        continue;
      }
      if (!started) {
        const entry = new URL(JSON.parse(config('at') || '"/"'), origin);
        await page.goto(entry.href);
        // A focused scenario can be the first to register the fixture.
        // Discovery reloads Studio before it can mount that project's frame.
        if (process.env.DISCOVERY_APP && origin === studio &&
            entry.searchParams.get('connect') === fixture && entry.searchParams.get('skip') === '1') {
          await page.locator('[data-testid="canvas-stage"] iframe[src*="__ed_frame="]').first()
            .waitFor({ state: 'attached', timeout: 15000 });
        }
        started = true;
        await settle();
        if (line === 'reload') continue;
      }
      const id = line.match(/"([^"]*)"/)?.[1],
        el = lookup(id || '');
      if (line === 'reload') {
        await page.reload();
        await settle();
      } else if (line.startsWith('fail fetch')) await page.route(id + '/**', (r) => r.abort());
      else if (line.startsWith('pass fetch')) await page.unroute(id + '/**');
      else if (line.startsWith('clock until')) {
        const [, path, expected, timeout] = line.match(/state (.+?) == (.*) within (\d+)/);
        await expectState(path, '==', expected, Number(timeout));
      } else if (line.startsWith('clock +')) {
        const ms = Number(line.split(' ')[1]);
        if (simulated) await page.clock.runFor(ms);
        else await page.waitForTimeout(ms);
      } else if (line === 'clock data' || line === 'clock settle') await settle();
      else if (line.startsWith('tap ')) {
        const [, mode, ...parts] = line.slice(line.lastIndexOf('"') + 1).split(' ');
        if (mode === 'hover') await el.hover();
        else if (mode === 'contextmenu') await el.click({ button: 'right' });
        else if (mode === 'wheel') await el.dispatchEvent('wheel', { deltaX: +parts[0], deltaY: +parts[1] });
        else if (mode === 'drag') {
          const [dx, dy, , x, y] = parts.map(Number),
            box = await el.boundingBox();
          await page.mouse.move(box.x + x, box.y + y);
          await page.mouse.down();
          await page.mouse.move(box.x + x + dx, box.y + y + dy);
          await page.mouse.up();
        } else await el.click();
      } else if (line.startsWith('type ')) {
        const [, key, text] = line.match(/^type "[^"]+" (key )?(".*")$/);
        if (key) await el.press(JSON.parse(text));
        else if (id === 'app')
          await page.evaluate((url) => window.navigation.navigate(url).finished.then(() => true), JSON.parse(text));
        else if (await el.evaluate((e) => e.tagName === 'SELECT')) await el.selectOption(JSON.parse(text));
        else await el.fill(JSON.parse(text));
      } else if (line.startsWith('expect state ')) {
        const [, path, op, rhs] = line.match(/state (.*?) (==|>=|!=) (.*)/);
        if (path === 'nav.tab' && op === '==') {
          const selected = '[role=tab][aria-selected=true][aria-controls="panel-' + JSON.parse(rhs) + '"]';
          await page.locator(selected).waitFor();
          assert.deepEqual(errors, []);
          continue;
        }
        await expectState(path, op, rhs);
      } else if (line.startsWith('expect text ')) {
        const value = JSON.parse(line.slice(line.indexOf(' == ') + 4));
        await page.waitForFunction(([id, value]) => {
          const node = document.querySelector('[data-testid="' + id + '"]');
          return node?.checkVisibility() && (node.matches('input,textarea,select') ? node.value : node.textContent) === value;
        }, [id, value]);
      } else if (line.startsWith('expect tree ')) {
        const present = line.startsWith('expect tree has');
        await el.waitFor({ state: present ? (origin === studio ? 'attached' : 'visible') : 'detached' });
      } else if (line.startsWith('expect focused '))
        assert.ok(await el.evaluate((e) => document.activeElement === e));
      else if (line.startsWith('expect disabled ')) assert.ok(await el.isDisabled());
      else throw Error('Unknown test step');
      if (errors.length) throw Error(errors[0]);
    }
  } catch (error) {
    throw Error(
      step +
        ' — ' +
        (errors[0] ?? error.message).slice(0, 800) +
        ' ' +
        JSON.stringify([...pending].map(req => req.url())),
    );
  } finally {
    await page.context().close();
  }
}
async function connection() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const get = (id) => page.getByTestId(id);
  const builtin = process.env.BUILTIN_PREVIEWS === '1';
  try {
    if (builtin) {
      await page.addInitScript(editor => {
        if (window === parent) return;
        addEventListener('message', e => {
          if (e.source === parent && e.origin === editor && e.data === 'exact-preview-connect')
            window.testPreviewPort = e.ports[0];
        });
      }, studio);
    }
    await page.goto(
      studio + '/?connect=' + ember + '&name=Ember&viewports=Core&show=Today,Welcome,Onboarding%20Goal',
    );
    // The exit animation must leave a usable canvas from its first frame.
    await page.evaluate(() => {
      document.addEventListener('animationstart', ({ animationName, target }) => {
        if (animationName === 'veilOut')
          window.veilExit = [getComputedStyle(target).pointerEvents, target.getAttribute('aria-hidden')];
      });
    });
    const sample = get('onboarding-frame').locator('iframe');
    await sample.contentFrame().getByTestId('water-count').first().waitFor();
    await get('onboarding-loading').waitFor({ state: 'detached' });
    const backdrop = get('canvas-stage');
    await backdrop.waitFor();
    assert.ok(await backdrop.evaluate(el => !!el.closest('[inert]')), 'Onboarding must keep the visible canvas inert');
    assert.equal(await get('canvas-loading').isVisible(), false, 'Setup must reveal the canvas under the scrim');
    assert.equal(await get('module-preview-notice').count(), 0);
    assert.equal(await get('onboarding-screen-0').getByText('/', { exact: true }).evaluate(
      path => getComputedStyle(path).fontFamily,
    ), 'ui-monospace, monospace');
    assert.equal(await sample.getAttribute('sandbox'), 'allow-scripts allow-same-origin allow-forms');
    if (builtin) {
      const guest = await (await sample.elementHandle()).contentFrame();
      await guest.waitForFunction(() => !!window.testPreviewPort);
      await get('onboarding-frame').evaluate(host => {
        host.addEventListener('message', event => { window.testPreviewReply = event.data; }, { once: true });
      });
      await guest.evaluate(() => window.testPreviewPort.postMessage('exact-design:preview-shown'));
      await page.waitForFunction(() => window.testPreviewReply === 'exact-design:preview-shown');
    }
    await get('onboarding-finish').click();
    await get('edit-app').waitFor();
    const views = page.locator('iframe[src*="/?__ed_frame="]');
    // A newly attached iframe can still have an empty URL. Wait for the
    // two previews used below to load before capturing their frame handles.
    await Promise.all([0, 1].map(i =>
      views.nth(i).contentFrame().getByTestId('water-count').first().waitFor({ state: 'attached' })));
    const today = await views.elementHandles();
    if (builtin) {
      assert.ok(await today[0].evaluate(el => el.getRootNode().host?.matches('exact-preview[data-exact-preview]')));
    }
    const frames = await Promise.all(today.map((el) => el.contentFrame()));
    assert.ok(frames.length >= 2, 'Expected multiple Today viewports');
    if (await page.evaluate(() => typeof SharedWorker === 'function')) {
      const engine = page.locator('iframe[title="Project data runtime"]');
      await engine.first().waitFor({ state: 'attached' });
      assert.equal(await engine.count(), 1, 'Expected one project runtime iframe');
      assert.equal(new URL(await engine.getAttribute('src')).origin, new URL(frames[0].url()).origin);
    }
    await get('preview').click();
    const preview = get('live-screen').locator('iframe[title="Live app preview"]');
    await preview.contentFrame().getByTestId('water-count').first().waitFor();
    await get('close-preview').click();
    await preview.waitFor({ state: 'detached' });
    const [a, b] = frames;
    assert.ok(await a.locator('#exact-root [data-k][data-site]').count());
    assert.equal((await page.request.get(ember + '/contract.json')).status(), 404);
    // Check both directions of the bridge on a real canvas preview.
    await get('toggle-plan').click();
    await a.waitForFunction(() => document.querySelectorAll('#ed-plan svg path, #ed-plan svg rect').length > 3);
    await get('toggle-plan').click();
    await a.locator('#ed-plan').waitFor({ state: 'detached' });
    const frame = await a.frameElement();
    const top = await frame.evaluate((el) => el.getBoundingClientRect().top);
    for (const deltaY of [50, -50]) {
      await a.evaluate((deltaY) => window.dispatchEvent(new WheelEvent('wheel', {
        deltaY, clientX: 50, clientY: 50, cancelable: true,
      })), deltaY);
      await page.waitForFunction(({ frame, expected }) =>
        Math.abs(frame.getBoundingClientRect().top - expected) < 1,
      { frame, expected: deltaY > 0 ? top - deltaY : top });
    }
    await a
      .getByTestId('water-more')
      .first()
      .evaluate((el) => el.click());
    await b.waitForFunction(() =>
      document.querySelector('[data-testid="water-count"]')?.textContent.startsWith('6 of 8'),
    );
    // The journal uses IndexedDB. Unsaved controls use a different channel,
    // and navigation stays local, so open the search sheet in both frames.
    for (const frame of [a, b]) {
      await frame.getByTestId('add-dinner').first().evaluate((el) => el.click());
      await frame.getByTestId('food-search').waitFor();
    }
    await a.getByTestId('food-search').fill('pizza');
    await b.waitForFunction(() => document.querySelector('[data-testid="food-search"]')?.value === 'pizza');
    await page.waitForFunction(() => window.veilExit);
    assert.deepEqual(await page.evaluate(() => window.veilExit), ['none', 'true']);
    await get('canvas-leaving').waitFor({ state: 'detached' });
    for (const frame of [a, b])
      await frame.getByTestId('add-cancel').first().evaluate((el) => el.click());
    await get('edit-app').click();
    await get('element-0').waitFor();
    await checkTarget(get('fold-element-0'));
    await checkTarget(get('element-0'));
    // macOS delivers contextmenu before the right button is released.
    // Escape here must cancel the pending menu without finishing Edit mode.
    await get('canvas-stage').evaluate((stage) => {
      stage.focus();
      stage.dispatchEvent(new PointerEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 340, clientY: 180,
      }));
    });
    await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      window.dispatchEvent(new PointerEvent('pointerup', { button: 2 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(await page.locator('#studio-menu').isVisible(), false);
    assert.equal(await page.locator('main').getAttribute('data-canvas-editing'), 'true');
    await get('element-0').click();
    await get('design-source').waitFor();
    assert.match(await get('design-source').textContent(), /app\.contract:\d+/);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
}
// A visible chart can still be missing from the inspector when its compiler
// site and the component call chain in the preview don't match.
async function chartSelection(apply = false) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  try {
    await page.goto(studio + '/?connect=' + ember + '&name=Ember&viewports=Phone&show=Activity&skip=1');
    await page.getByTestId('edit-app').click();
    const frame = page.frameLocator('iframe[src*="/activity?"][src*="__ed_frame="]').first();
    await frame.locator('#exact-inspect').waitFor({ state: 'attached' });
    const chart = frame.getByTestId('hourly');
    await chart.waitFor();
    assert.ok(await chart.getAttribute('data-site'), 'Hourly has no source site');
    const bars = chart.locator('[data-stagger][data-site]');
    const instances = await bars.evaluateAll((nodes) =>
      nodes.map((node) => JSON.stringify(window.exact.instanceOf(node))));
    assert.equal(new Set(instances).size, 24, 'Expected 24 selectable hour instances');
    const picked = page.waitForResponse((res) => res.url().endsWith('/__exact_design/feedback') &&
      res.request().postDataJSON()?.kind === 'pick');
    await bars.nth(7).evaluate((bar) => {
      bar.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = bar.getBoundingClientRect();
      window.__exactDesignPick(rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    assert.equal((await picked).status(), 200, 'The helper rejected the first pick');
    const source = await page.getByTestId('design-source').innerText();
    assert.match(source, /^cards\.contract:\d+$/);
    const readLines = async name => (await readFile(new URL('./ember/' + name, import.meta.url), 'utf8')).split('\n');
    const lines = await readLines('cards.contract');
    const app = await readLines('app.contract');
    const line = Number(source.split(':')[1]);
    const declaration = lines.slice(line - 1, line + 1).join('\n');
    assert.match(declaration, /^\s*column flex=1\s+height=pct\(v, top\)/, 'Expected the hourly bar source');
    const location = (call, file, rows) => {
      const i = rows.findIndex(line => line.trimStart().startsWith(call));
      assert.ok(i >= 0, call);
      return `${file}:${i + 1}:${rows[i].indexOf(call) + 1}`;
    };
    const hint = page.getByTestId('design-source').locator('..');
    assert.equal(await hint.getAttribute('data-tip'), `Hourly · ${source} · Called at ${location('Hourly(', 'app.contract', app)}`);

    // Pick the card's padding, then exercise the real draft channel.
    await chart.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      const rect = el.getBoundingClientRect();
      window.__exactDesignPick(rect.left + 9, rect.top + 30);
    });
    const gap = page.getByLabel('Gap all', { exact: true });
    await page.waitForFunction(() => document.querySelector('input[aria-label="Gap all"]')?.value === '16');
    const activity = await (await chart.elementHandle()).ownerFrame();
    const waitGap = (value) => activity.waitForFunction((value) =>
      getComputedStyle(document.querySelector('[data-testid="hourly"]')).gap === value, value);
    await waitGap('16px');
    await gap.fill('23');
    await gap.press('Tab');
    await waitGap('23px');
    await page.locator('[data-testid="apply-design"]:enabled').waitFor();
    if (apply) {
      const file = resolve(process.env.TEST_EMBER_DIR, 'cards.contract');
      const before = lines.join('\n');
      const read = () => readFile(file, 'utf8');
      assert.equal(await read(), before, 'Draft wrote to source');
      await page.getByTestId('undo').filter({ visible: true }).click();
      await waitGap('16px');
      assert.equal(await read(), before, 'Undo wrote to source');
      await gap.fill('23');
      await gap.press('Tab');
      await waitGap('23px');
      const original = await chart.getAttribute('data-site');
      const plan = await chart.evaluate(() => window.exact.plan);
      const pickedSource = await page.getByTestId('design-source').innerText();
      await page.getByTestId('apply-design').click();
      await page.getByTestId('apply-design').waitFor({ state: 'hidden', timeout: 60000 });
      const after = before.replace('gap=16 testId="hourly"', 'gap=23 testId="hourly"');
      assert.notEqual(after, before);
      assert.ok(await read() === after, 'Apply should only write the selected gap');
      assert.ok(await readFile(resolve(process.env.TEST_EMBER_DIR, 'app.contract'), 'utf8') === app.join('\n'),
        'Apply changed the caller');
      // A draft can already paint this gap. Require a new plan and the
      // same inspector selection before checking the persisted Timeline.
      await activity.waitForFunction(old => window.exact?.plan && window.exact.plan !== old, plan, { timeout: 120000 });
      await waitGap('23px');
      assert.equal(await chart.getAttribute('data-site'), original);
      await page.waitForFunction(() => document.querySelector('input[aria-label="Gap all"]')?.value === '23');
      assert.equal(await page.getByTestId('design-source').innerText(), pickedSource);
      await page.reload();
      await page.getByTestId('toggle-timeline').filter({ visible: true }).click();
      await page.getByRole('button', { name: /Change .*Apply to code/ }).click();
      assert.match(await page.getByTestId('timeline-detail').innerText(), /gap/i);
      assert.ok(await read() === after, 'Reload changed the applied source');
      return;
    }
    await page.getByTestId('discard-design').click();
    await waitGap('16px');
    // The heading comes from Head, even when its caller is another component.
    await chart.getByRole('heading').evaluate((heading) => {
      const rect = heading.getBoundingClientRect();
      window.__exactDesignPick(rect.left + 5, rect.top + rect.height / 2);
    });
    const head = lines.findIndex(line => line === 'component Head:');
    const title = lines.findIndex((line, i) => i > head && line.trim() === 'text title role="heading"');
    const expected = `Head · cards.contract:${title + 1} · Called at ${location('Head(title="Today"', 'cards.contract', lines)}`;
    await page.waitForFunction(text =>
      document.querySelector('[data-testid="design-source"]')?.parentElement.dataset.tip === text, expected);
  } finally {
    await page.context().close();
  }
}
async function sharedCharts() {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    const id = process.env.SHARED_CHART_BUILD;
    await page.goto(ember + '/activity?__ed_before=' + id);
    const charts = page.getByTestId('hourly');
    await charts.nth(1).waitFor({ timeout: 10000 });
    const roots = await charts.evaluateAll((nodes) => nodes.map((node) => node.dataset.site));
    assert.ok(roots[0] && roots[0] === roots[1], 'Both charts should map to one declaration');
    const headings = await charts.getByRole('heading').evaluateAll((nodes) =>
      nodes.map((node) => node.dataset.site));
    assert.ok(headings[0] && headings[0] === headings[1], 'Missing nested chart heading site');
    const bars = await charts.locator('[data-stagger]').evaluateAll((nodes) =>
      nodes.map((node) => ({ site: node.dataset.site, instance: window.exact.instanceOf(node) })));
    assert.equal(bars.length, 48);
    assert.ok(bars[0].site && bars.every((bar) => bar.site === bars[0].site), 'Missing shared bar site');
    assert.equal(new Set(bars.map((bar) => JSON.stringify(bar.instance))).size, 48, 'Caller or row key lost');
  } finally {
    await page.context().close();
  }
}
async function withLocalApp(run) {
  // Reserve the same address throughout, but fail every connection until
  // the user starts the app and refreshes the open onboarding dialog.
  let online = true;
  const app = createServer((req, res) => {
    if (!online) return req.socket.destroy();
    if (req.url === '/routes.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ routes: [{ name: 'home', pattern: '/' }, { name: 'note', pattern: '/note/:id' }] }));
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    const text = req.url.startsWith('/note/7') ? 'Manual preview' : 'Screen preview';
    res.end('<!doctype html><title>Library</title><p>' + text + '</p>');
  });
  try {
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    await run('http://127.0.0.1:' + app.address().port, value => { online = value; });
  } finally {
    app.close();
  }
}

async function directPreview(engine, origin, blocked = false) {
  const page = await engine.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  const get = id => page.getByTestId(id).first();
  async function check(id) {
    if (blocked) {
      const notice = id === 'preview-app' ? get('live-screen').getByTestId('module-preview-notice') : get('module-preview-notice');
      await notice.getByText('bun run dev:exact3 --preview-project=' + origin, { exact: true }).waitFor();
      await notice.getByText('bun run dev:exact3 --module-previews', { exact: true }).waitFor();
      assert.equal(await get(id).count(), 0);
    } else {
      const frame = get(id).locator('iframe');
      await frame.contentFrame().getByText('Manual preview').waitFor();
      const url = new URL(await frame.getAttribute('src'));
      assert.equal(url.pathname, '/note/7');
      assert.equal(url.searchParams.get('test'), '1');
      assert.equal(await get('module-preview-notice').count(), 0);
    }
  }
  try {
    await page.goto(studio);
    await get('canvas-loading').waitFor({ state: 'detached' });
    await get('view-view-1').click();
    await get('preview-url').fill(origin + '/note/7?test=1');
    await get('preview-url').press('Enter');
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await page.reload();
      await check('view-1-app');
      await get('canvas-loading').waitFor({ state: 'detached' });
      await get('preview').click();
      await check('preview-app');
      await get('close-preview').click();
    }
  } finally {
    await page.context().close();
  }
}

async function recoverDiscovery(engine, origin, setOnline) {
  setOnline(false);
  const context = await engine.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(20000);
  try {
    const page = await context.newPage();
    const get = id => page.getByTestId(id);
    const writes = [];
    page.on('request', request => {
      if (request.url() === studio + '/_studio/library') writes.push(request.postDataJSON().op);
    });
    await page.goto(studio + '/?connect=' + origin + '&viewports=Phone');
    await get('onboarding-error').waitFor();
    assert.equal(await get('onboarding-title').textContent(), 'Set up project');
    setOnline(true);
    await get('onboarding-refresh').click();
    await get('onboarding-frame').locator('iframe').contentFrame().getByText('Screen preview').waitFor();
    await get('onboarding-loading').waitFor({ state: 'detached' });
    assert.equal(await get('onboarding-title').textContent(), 'Set up project');
    assert.equal(await get('onboarding-summary').textContent(), '1 screen × 1 device');
    await get('onboarding-finish').click();
    await page.locator('[data-testid="canvas-stage"] iframe').first().contentFrame().getByText('Screen preview').waitFor();
    assert.deepEqual(writes, ['prepare', 'onboard']);
  } finally {
    await context.close();
  }
}

async function reconnectProject(engine, origin, collage = false) {
  const context = await engine.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(20000);
  try {
    // Recreate a cold launcher with a saved workspace but no registration.
    const seed = await context.newPage();
    await seed.route('**/_preview-project', route => route.fulfill({ status: 400 }));
    await seed.goto(studio + '/?connect=' + origin + '&name=Saved&viewports=Phone&skip=1');
    await seed.getByTestId('document-name').filter({ hasText: 'Saved' }).waitFor();
    await seed.waitForURL(url => url.searchParams.has('project'));
    const key = new URL(seed.url()).searchParams.get('project');
    if (collage) {
      // Naming the project can precede the final workspace render. Open
      // the popover only after startup has finished replacing controls.
      await seed.getByTestId('canvas-loading').waitFor({ state: 'detached' });
      await seed.getByTestId('layout-options').click();
      await seed.getByTestId('layout-collage').click();
    }
    await seed.close();

    const page = await context.newPage();
    const canvas = page.getByTestId('canvas-stage');
    if (collage) {
      // Allow Studio to name the workspace before registration completes.
      await page.route('**/_preview-project', async route => {
        await page.waitForURL(url => url.searchParams.get('project') === key &&
          url.searchParams.get('layout') === 'collage');
        await route.continue();
      }, { times: 1 });
    }
    await page.goto(studio);
    await canvas.locator('iframe').first().contentFrame().getByText('Screen preview').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('project'), key);
    assert.equal(new URL(page.url()).searchParams.get('layout'), collage ? 'collage' : null);
    assert.equal(await page.getByTestId('document-name').textContent(), 'Saved');

    // Enter a concrete path for a dynamic route on the approved project.
    if (!collage) await manualScreen(page, '/note/7');
  } finally {
    await context.close();
  }
}

async function manualScreen(page, path) {
  await page.getByTestId('add-screen').click();
  await page.getByTestId('new-screen-name').fill('Manual');
  await page.getByTestId('new-screen-route').fill(path);
  await page.getByTestId('create-screen').click();
  const manual = page.getByTestId('canvas-stage').locator('iframe[src*="' + path + '"]').first();
  await manual.contentFrame().getByText('Manual preview').waitFor();
  await page.reload();
  await manual.contentFrame().getByText('Manual preview').waitFor();
}

async function declaredProject(engine, origin) {
  const context = await engine.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(20000);
  try {
    const page = await context.newPage();
    await page.goto(studio + '/?connect=' + origin + '&name=Declared');
    await page.getByTestId('onboarding-error').waitFor();
    await page.getByTestId('onboarding-connect-only').click();
    await page.getByTestId('onboarding').waitFor({ state: 'detached' });
    await manualScreen(page, '/manual');
  } finally {
    await context.close();
  }
}

async function runtimeDiscovery() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(20000);
  const page = await context.newPage();
  const get = id => page.getByTestId(id);
  const policy = () => page.locator('script[data-preview-origins]').getAttribute('data-preview-origins');
  try {
    await page.goto(studio);
    await get('project-connection').click();
    const initial = await policy();
    await get('menu-new-project').click();
    await get('project-name').fill('Discovered library');
    await get('project-url').fill(process.env.DISCOVERY_APP);
    await get('save-project').click();
    await get('onboarding-frame').locator('iframe').contentFrame().getByText('Screen preview').waitFor();
    await get('onboarding-loading').waitFor({ state: 'detached' });
    const bridge = new URL(await get('onboarding-frame').locator('iframe').getAttribute('src')).origin;
    assert.ok(!initial.split(' ').includes(bridge));
    assert.equal(await policy(), [...initial.split(' '), bridge].sort().join(' '));
    await get('onboarding-finish').click();
    const canvas = page.locator('[data-testid="canvas-stage"] iframe').first();
    await canvas.contentFrame().getByText('Screen preview').waitFor();
    assert.equal(new URL(await canvas.getAttribute('src')).origin, bridge);
    await page.reload();
    await canvas.contentFrame().getByText('Screen preview').waitFor();
    assert.equal(await get('document-name').textContent(), 'Discovered library');
    assert.equal(await get('onboarding').count(), 0);
  } finally {
    await context.close();
  }
}

// Projects share one origin and storage across tabs. A reload and a switch
// must both recover the last edit to the requested project.
async function projectTabs(engine, library) {
  const context = await engine.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(15000);
  const wait = (page, name) =>
    page.waitForFunction(
      (n) =>
        document.querySelector('[data-testid="document-name"]')?.textContent === n &&
        new URL(location.href).searchParams.has('project'),
      name,
    );
  const open = async (origin, name) => {
    const page = await context.newPage();
    await page.goto(studio + '/?connect=' + origin + '&name=' + name + '&viewports=Phone&skip=1');
    await wait(page, name);
    if (process.env.DISCOVERY_APP) await loaded(page, name);
    return page;
  };
  async function loaded(page, name) {
    const frame = page.locator('[data-testid="canvas-stage"] iframe[src*="__ed_frame="]').first();
    const content = frame.contentFrame();
    const target = name === 'Ember' ? content.getByTestId('water-count').first() : content.getByText('Screen preview');
    await target.waitFor({ state: 'attached' });
    const origin = await frame.evaluate(el => new URL(el.src).origin);
    if (process.env.BUILTIN_PREVIEWS === '1') {
      assert.ok(await frame.evaluate(el => el.getRootNode().host?.matches('exact-preview[data-exact-preview]')));
      const allowed = await page.locator('script[data-preview-origins]').getAttribute('data-preview-origins');
      assert.ok(allowed.split(' ').includes(origin));
    }
    return origin;
  }
  const resize = async (page, width) => {
    await page.locator('[data-testid^="view-view-"]').first().click();
    const field = page.getByTestId('frame-width');
    await field.fill(width);
    await field.press('Enter');
    await page.waitForFunction(
      (w) => document.querySelector('[data-testid^="view-view-"]')?.textContent.includes(w + ' ×'),
      width,
    );
  };
  const check = async (page, name, width) => {
    await wait(page, name);
    await page.locator('[data-testid^="view-view-"]').first().click();
    assert.equal(await page.getByTestId('frame-width').inputValue(), width);
  };
  try {
    const a = await open(ember, 'Ember'),
      b = await open(library, 'Library');
    const first = await loaded(a, 'Ember'), second = await loaded(b, 'Library');
    assert.notEqual(first, second);
    if (process.env.BUILTIN_PREVIEWS === '1') {
      const policy = await a.evaluate(async unknown => {
        const list = document.querySelector('script[data-preview-origins]').dataset.previewOrigins;
        const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
        const probe = document.querySelector('exact-preview[data-exact-preview]').cloneNode(false);
        probe.setAttribute('src', unknown);
        document.body.append(probe);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const blocked = !probe.shadowRoot?.querySelector('iframe');
        probe.remove();
        return { list, csp, blocked };
      }, unconnected);
      assert.equal(policy.csp, 'frame-src ' + policy.list);
      assert.ok(!policy.list.split(' ').includes(unconnected) && policy.blocked);
    }
    await Promise.all([resize(a, '512'), resize(b, '640')]);
    // Keep the original policy in the first tab until it selects the new app.
    if (process.env.DISCOVERY_APP) {
      const list = await a.locator('script[data-preview-origins]').getAttribute('data-preview-origins');
      assert.ok(!list.split(' ').includes(second));
      await b.reload();
    } else await Promise.all([a.reload(), b.reload()]);
    await check(a, 'Ember', '512');
    await check(b, 'Library', '640');
    const previousMarks = await a.locator('studio-marks').elementHandle();
    const before = await previousMarks.evaluate((node) => node.querySelector('canvas').toDataURL());
    await a.getByRole('button', { name: 'Projects', exact: true }).first().click();
    await a.getByRole('menuitemradio', { name: /^Library/ }).click();
    assert.equal(await loaded(a, 'Library'), second);
    await check(a, 'Library', '640');
    if (!process.env.DISCOVERY_APP) {
      const retained = await previousMarks.evaluate((node) => node.isConnected);
      if (!retained) assert.equal(await previousMarks.evaluate((node) => node.childElementCount), 0,
        'The retired editor must release its drawing surface');
    }
    const canvas = a.locator('studio-marks canvas');
    await canvas.waitFor();
    assert.equal(await canvas.count(), 1);
    assert.notEqual(await canvas.evaluate((node) => node.toDataURL()), before,
      'Switching from a 512px to a 640px frame must repaint the drawing surface');
    await a.getByRole('button', { name: 'Projects', exact: true }).first().click();
    await a.getByRole('menuitemradio', { name: /^Ember/ }).click();
    await check(a, 'Ember', '512');
    assert.equal(await loaded(a, 'Ember'), first);
    assert.equal(await loaded(b, 'Library'), second);
  } finally {
    await context.close();
  }
}
async function publication() {
  if (!site) {
    temp = await mkdtemp(resolve(tmpdir(), 'ember-release-'));
    site = resolve(temp, 'site');
    execFileSync(cli, [
      '--static-web', 'build', resolve('exact3/ember'), '--out', site,
    ], { stdio: 'inherit' });
  }
  return site;
}
try {
  if (matches('web input') || matches('startup input') || matches('preview focus') || matches('studio shortcuts') ||
      matches('ember shared journal') || matches('published shared journal') || matches('published storage migration')) {
    async function checkInput(engine) {
      for (const [name, origin] of [['ember', ember], ['published', publishedOrigin]]) {
        if (!matches(name + ' shared journal')) continue;
        await sharedJournal(engine, origin, name === 'published' ? await publication() : null);
        console.log('PASS', engine.browserType().name(), name, 'v1 journal, simultaneous appends, queued changes and reloads');
        passed++;
      }
      if (matches('published storage migration')) {
        await storageMigration(engine, await publication());
        console.log('PASS', engine.browserType().name(), 'published storage migration, large diaries and failure recovery');
        passed++;
      }
      if (matches('studio shortcuts')) {
        await studioShortcuts(engine, studio);
        console.log('PASS', engine.browserType().name(), 'Studio tool shortcuts, workspace undo, redo and save');
        passed++;
      }
      if (matches('startup input')) {
        await startup(engine, studio, ember);
        await journalStartup(engine, ember);
        await journalStartup(engine, publishedOrigin, await publication());
        console.log('PASS', engine.browserType().name(), 'startup input before scripts, worker, workspace and journal');
        passed++;
      }
      if (matches('preview focus')) {
        await setupFocus(engine, studio, ember);
        if (engine === browser) await setupPreview(engine, studio, helper);
        await studioPreviewFocus(engine, studio, ember);
        console.log('PASS', engine.browserType().name(), 'Studio preview focus and embedded Ember keyboard input');
        passed++;
      }
      if (!matches('web input')) return;
      await emberInput(engine, ember);
      await emberInput(engine, publishedOrigin, await publication());
      await studioTouch(engine, studio, ember);
      console.log('PASS', engine.browserType().name(), 'Ember keyboard and touch input and Studio touch selection');
      passed++;
    }
    await checkInput(browser);
    if (process.env.EXACT3_WEBKIT === '1') {
      const webkitBrowser = await webkit.launch();
      try {
        await checkInput(webkitBrowser);
      } finally {
        await webkitBrowser.close();
      }
    }
  }
  if (matches('studio interactions')) {
    await studioInteractions(browser, studio);
    console.log('PASS Studio modal focus, shortcuts and menu placement');
    passed++;
  }
  if (matches('studio settings migration')) {
    await studioSettings(browser, studio);
    console.log('PASS Studio imports previous preferences and keeps newer choices');
    passed++;
  }
  for (const [name, origin] of [['ember', ember], ['published', publishedOrigin]]) {
    if (matches(name + ' radio navigation')) {
      await emberRadios(browser, origin, origin === publishedOrigin ? await publication() : null);
      console.log('PASS', name, 'radio focus, selection, wrapping and Tab order');
      passed++;
    }
    if (!matches(name + ' interactions')) continue;
    await emberInteractions(browser, origin, origin === publishedOrigin ? await publication() : null);
    console.log('PASS', name, 'sheet dismissal, keyboard containment, history and reset confirmation');
    passed++;
  }
  if (matches('studio data publication')) {
    await studioData(browser, studio, helper);
    console.log('PASS Studio data on the official Exact3 web publisher');
    passed++;
  }
  if (matches('published Ember graphics')) {
    await checkGraphics(browser, await publication());
    console.log('PASS published Ember live rings, hourly bars and responsive tabs');
    passed++;
  }
  if (matches('ember data publication')) {
    await publishedData(browser, await publication());
    console.log('PASS Ember data across two Exact3 publications');
    passed++;
  }
  if (matches('connection published canvas')) {
    await publishedCanvas(browser, helper, ember, process.env.SHARED_CHART_BUILD);
    console.log('PASS published Auto height and Before canvas settings');
    passed++;
  }
  if (matches('connection published controls')) {
    await sharedControls(browser, ember);
    console.log('PASS multi-field changes across three published Ember previews');
    passed++;
  }
  if (matches('connection')) {
    await connection();
    console.log('PASS Studio connection, Ember source selection, shared search and water log');
    passed++;
  }
  if (matches('connection hourly chart')) {
    await chartSelection();
    console.log('PASS Studio selection of a repeated Ember hourly bar, draft and discard');
    passed++;
  }
  if (matches('connection shared charts')) {
    await sharedCharts();
    console.log('PASS Shared Ember chart sites and distinct row instances');
    passed++;
  }
  if (process.env.DISCOVERY_APP && matches('runtime discovery')) {
    await runtimeDiscovery();
    console.log('PASS runtime discovery, onboarding, canvas and reload');
    passed++;
  }
  async function checkProjects(engine) {
    const name = engine.browserType().name();
    if (matches('direct preview') && (process.env.DISCOVERY_APP || process.env.BUILTIN_PREVIEWS !== '1')) {
      await withLocalApp(origin => directPreview(engine, origin));
      if (process.env.DISCOVERY_APP) await directPreview(engine, unconnected, true);
      console.log('PASS', name, 'direct preview content and recovery after Enter and reload');
      passed++;
    }
    if (process.env.DISCOVERY_APP && matches('runtime recovery')) {
      await withLocalApp((origin, setOnline) => recoverDiscovery(engine, origin, setOnline));
      console.log('PASS', name, 'offline onboarding refresh, default project name and one prepare');
      passed++;
    }
    if (process.env.DISCOVERY_APP && matches('reconnect')) {
      await withLocalApp(origin => reconnectProject(engine, origin));
      console.log('PASS', name, 'reopen saved project and persist manual route');
      passed++;
      await withLocalApp(origin => reconnectProject(engine, origin, true));
      console.log('PASS', name, 'reconnect from root with saved Collage layout');
      passed++;
    }
    if (process.env.DECLARED_APP && matches('manual route')) {
      await declaredProject(engine, process.env.DECLARED_APP);
      console.log('PASS', name, 'manual route without a manifest on a declared project');
      passed++;
    }
    if (matches('studio chat rendering')) {
      // Force a first visit even when earlier tests registered the shared
      // fixture. Route restoration after discovery must not rewind chat.
      if (process.env.DISCOVERY_APP) await withLocalApp(origin => studioChat(engine, studio, origin));
      else await studioChat(engine, studio, fixture);
      console.log('PASS', name, 'Studio chat renders bold assistant text and preserves literal user messages');
      passed++;
    }
    if (matches('tabs')) {
      if (engine === browser) await projectTabs(engine, fixture);
      else await withLocalApp(origin => projectTabs(engine, origin));
      console.log('PASS', name, 'independent edits across two Studio tabs, reload and project switch');
      passed++;
    }
  }
  await checkProjects(browser);
  if (process.env.DISCOVERY_APP && process.env.EXACT3_WEBKIT === '1' &&
      ['direct preview', 'runtime recovery', 'reconnect', 'manual route', 'tabs', 'studio chat rendering'].some(matches)) {
    const engine = await webkit.launch();
    try { await checkProjects(engine); } finally { await engine.close(); }
  }
  for (const [name, origin] of [
    ['published', publishedOrigin],
    ['ember', ember],
    ['studio', studio],
  ]) {
    const suite = (
      await readFile(
        new URL(
          name === 'studio' ? '../studio/app.test.contract' : '../examples/ember/app.test.contract',
          import.meta.url,
        ),
        'utf8',
      )
    )
      .replaceAll('http://127.0.0.1:5174', unconnected)
      .replaceAll('http://127.0.0.1:5175', helper)
      .replaceAll('http://127.0.0.1:5176', fixture);
    for (const test of suite.split(/^test "/m).slice(1)) {
      const [title, ...body] = test.split('"\n');
      if (!matches(name + ' ' + title)) continue;

      try {
        // This scenario needs a live, predeclared screen, not the manifest-less
        // server used by the project setup scenarios.
        const steps = body.join('"\n');
        await run(origin, title === 'connect a live app and persist its linked viewports'
          ? steps.replaceAll(unconnected, ember) : steps);
        console.log('PASS', name, title);
        passed++;
      } catch (error) {
        console.error('FAIL', name, title, error.message);
        failures++;
      }
    }
  }
  if (matches('connection rebuild')) {
    const { rebuild } = await import('./tests/rebuild.mjs');
    await rebuild(browser, ember);
    console.log('PASS live CSS reload, retained route, last good publication and recovery');
    passed++;
  }
  // Apply changes the private publication. Run it after all baseline checks.
  if (matches('connection apply')) {
    await chartSelection(true);
    console.log('PASS Studio draft undo, Apply, rebuilt selection and persistent history');
    passed++;
  }
} finally {
  await browser.close();
  if (temp) await rm(temp, { recursive: true, force: true });
}
console.log({ passed, failures });
if (failures || !passed) process.exitCode = 1;
