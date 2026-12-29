import assert from 'node:assert/strict';
import { checkCopy, checkTranscript, stubClipboard } from './studio-input.mjs';

export async function studioData(browser, studio, helper) {
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const errors = [];
  const operations = new Set();
  context.setDefaultTimeout(8000);
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));
  context.on('response', (response) => {
    if (!response.url().startsWith(studio + '/_studio/')) return;
    if (!response.ok() || !response.fromServiceWorker()) errors.push(response.url());
    operations.add(response.url().split('/').pop());
  });
  const page = await context.newPage();
  const url = studio + '/data-test/index.html';
  const expect = (text, tab = page) => tab.getByText(text, { exact: true }).waitFor();
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  try {
    const reply = (id, text, kind = 'text') => ({
      id, text, kind, state: '', detail: '', files: [], swatches: [], compare: false,
    });
    const stable = reply('stable', 'Keep `this`');
    const user = reply('user', '**literal**', 'user');
    let entries = [user, reply('answer', '**Hello**'), stable];
    const layers = ['text', 'button', 'box'].map((kind, i) => ({
      kind, id: kind, name: kind, text: 'Sample', fill: '#123456', x: 5, y: 25 * i,
      width: 70, height: 24, widthMode: i ? 'fixed' : 'fill', right: 15, fontSize: 17, radius: 7,
    }));
    const frame = { id: 'a', screenId: 's', name: 'Phone', x: 20, y: 32, width: 100, height: 100 };
    const drawing = JSON.stringify({
      active: 'a', screens: [{ id: 's', name: 'Home', layers: [] }],
      views: [frame, { ...frame, id: 'b', x: 24, y: 240 }],
    });
    await context.route(studio + '/data-test/replies', (route) => route.fulfill({ json: { entries, layers, drawing } }));
    // Stub the remote helper only. Contract and the page handle all 18 source requests.
    let subscriptions = 0;
    await context.route(helper + '/previews', (route) => {
      subscriptions++;
      const body = [false, true].map((ready) =>
        'data: ' + JSON.stringify({ frames: [{ id: 'preview', ready, height: 600 }] }) + '\n\n').join('');
      return route.fulfill({ contentType: 'text/event-stream', body });
    });
    await context.route(helper + '/expo/setup', (route) =>
      route.fulfill({ json: { ok: true, account: 'Fixture account' } }));
    await context.route(helper + '/agent/action', (route) => route.fulfill({ json: { records: [] } }));
    await stubClipboard(page);
    await page.goto(url);
    await expect('Add screen');
    await checkCopy(page);
    const entry = await page.evaluate(() => performance.getEntriesByType('resource')
      .find(({ name }) => /\/data-test\/exact-app-modules\/[^/]+\/index\.js$/.test(name))?.name);
    assert.ok(entry, 'Studio module loaded from the published fixture');
    if (process.env.BUILTIN_PREVIEWS === '1') {
      const adapter = await page.request.get(new URL('frame.js', entry).href);
      assert.equal(adapter.status(), 404, 'SDK previews should not ship the compatibility module');
    } else {
      await checkFrame(page, helper, entry);
    }
    const source = page.getByTestId('menu-source');
    const menu = page.locator('#studio-menu');
    const bitmap = page.locator('studio-marks canvas');
    const pixel = (x, y) => bitmap.evaluate((el, [x, y]) =>
      [...el.getContext('2d').getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1).data], [x, y]);
    const focusText = () => page.evaluate(() => document.activeElement.textContent);
    assert.equal(await menu.isVisible(), false);
    await source.click({ button: 'right' });
    await menu.waitFor();
    await page.waitForFunction(() => document.activeElement.textContent === 'Clear selection');
    assert.equal(await source.getAttribute('aria-pressed'), 'true');
    // Drag aligns the frames at x = 10 + (20 + 4) * 1.5. The guide
    // extends past the selected frame and its white lower-right handle.
    assert.deepEqual(await pixel(196, 208), [255, 255, 255, 255]);
    const [red, green, blue, alpha] = await pixel(46, 220);
    assert.ok(red > blue && blue > green && alpha > 0, 'expected a pink snap guide');
    await page.getByTestId('drawing').evaluate((el) => { el.style.width = '260px'; });
    await page.waitForFunction(() => document.querySelector('studio-marks canvas').width === 520);
    assert.deepEqual(await pixel(196, 208), [255, 255, 255, 255]);
    await page.keyboard.press('ArrowDown');
    assert.equal(await focusText(), 'Cancel');
    const shadow = locator => locator.evaluate(el => getComputedStyle(el).boxShadow);
    assert.match(await shadow(menu.getByRole('menuitem', { name: 'Cancel' })), /rgb\(13, 153, 255\).*2px/);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await focusText(), 'Menu source');
    await source.click({ button: 'right' });
    await menu.getByText('Clear selection').click();
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await source.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await pixel(196, 208), [0, 0, 0, 0]);
    // The native hatch is inert in this publication. The root web module
    // must pin the scheme and keep selected presses in their colour family.
    const pressed = async (name, background, ink) => {
      const control = page.getByRole('button', { name, exact: true });
      await control.hover();
      await page.mouse.down();
      try {
        const paint = await control.evaluate((node) => {
          const style = getComputedStyle(node);
          return [style.backgroundColor, style.color];
        });
        assert.equal(paint[0], background, name + ' pressed fill');
        if (ink) assert.equal(paint[1], ink, name + ' pressed text');
      } finally {
        await page.mouse.up();
      }
    };
    const scheme = (value) => page.waitForFunction((expected) =>
      getComputedStyle(document.documentElement).colorScheme === expected, value);
    const checkPaint = async (tab, selected) => {
      const style = (id, prop) => tab.getByTestId(id).evaluate((el, key) => getComputedStyle(el)[key], prop);
      await tab.getByTestId('art-text').waitFor();
      assert.equal(await style('art-text', 'width'), selected ? '190px' : '180px');
      assert.equal(await style('art-button', 'width'), selected ? '80px' : '70px');
      assert.equal(await style('art-text', 'fontSize'), layers[0].fontSize + 'px');
      assert.equal(await style('art-text', 'color'), 'rgb(18, 52, 86)');
      assert.equal(await style('art-box', 'borderRadius'), layers[2].radius + 'px');
      assert.equal(await style('art-button', 'borderRadius'), '7px');
      assert.equal(await style('code', 'resize'), 'vertical');
      assert.equal(await style('key', 'userSelect'), 'all');
      assert.equal(await style('parked', 'visibility'), selected ? 'hidden' : 'visible');
      assert.equal(await style('mark', 'translate'), '-50% -50%');
      const chevron = await tab.getByTestId('mark').locator('svg path').getAttribute('d');
      assert.equal(chevron, selected ? 'M0 0 m9 18 6-6-6-6' : 'M0 0 m6 9 6 6 6-6');
      await tab.getByTestId('meter').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      assert.equal(await style('meter', 'translate'), selected ? '-25%' : '-75%');
      assert.equal(await style('meter', 'transitionDuration'), selected ? '0s' : '0.24s');
      const swatch = await style('swatch', 'backgroundImage');
      assert.equal(await style('swatch', 'backgroundColor'), selected ? 'rgba(171, 205, 239, 0.5)' : 'rgb(1, 2, 3)');
      if (selected) assert.equal(swatch, 'none');
      else assert.match(swatch, /linear-gradient\(135deg, .*rgb\(18, 52, 86\) 50%/);
    };
    await scheme('light');
    await checkPaint(page, false);
    // Tab while hovering a tool. The focus ring must replace the wash and
    // keep its inner panel band. Hidden actions must appear for Tab alone.
    const pan = page.getByRole('button', { name: 'Pan', exact: true });
    const reveal = page.getByTestId('reveal');
    const opacity = locator => locator.evaluate(el => getComputedStyle(el).opacity);
    await pan.hover();
    assert.match(await shadow(pan), /100px/);
    await page.getByRole('button', { name: 'Layer', exact: true }).press('Tab');
    assert.equal(await pan.evaluate(el => el.matches(':focus-visible')), true);
    assert.match(await shadow(pan), /rgb\(13, 153, 255\).*2px.*rgb\(255, 255, 255\).*3px/);
    await page.emulateMedia({ forcedColors: 'active' });
    assert.deepEqual(await pan.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.outlineStyle, style.outlineWidth, style.outlineOffset];
    }), ['solid', '2px', '-2px']);
    await page.emulateMedia({ forcedColors: 'none' });
    assert.equal(await opacity(reveal), '0');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await opacity(reveal), '1');
    assert.match(await shadow(reveal), /2px/);
    await page.keyboard.press('Tab');
    assert.equal(await opacity(reveal), '0');
    await reveal.hover();
    assert.equal(await opacity(reveal), '1');
    const disabled = page.getByTestId('disabled');
    await disabled.hover();
    assert.equal(await opacity(disabled), '0.4');
    assert.equal(await shadow(disabled), 'none');
    const option = page.getByTestId('option');
    await option.hover();
    assert.equal(await option.evaluate(el => getComputedStyle(el).borderTopColor), 'rgb(184, 184, 184)');
    await pressed('Layer', 'rgb(245, 245, 245)');
    await scheme('dark');
    await checkPaint(page, true);
    await option.hover();
    assert.equal(await option.evaluate(el => getComputedStyle(el).borderTopColor), 'rgb(122, 122, 122)');
    await pressed('Layer', 'rgb(15, 58, 89)');
    await scheme('light');
    await pressed('Pan', 'rgb(229, 229, 229)');
    await scheme('dark');
    await pressed('Pan', 'rgb(5, 90, 153)');
    await scheme('light');
    await pressed('Point', 'rgb(229, 229, 229)', 'rgb(36, 36, 36)');
    await scheme('dark');
    await pressed('Point', 'rgb(15, 58, 89)');
    await scheme('light');
    const mixed = page.getByTestId('mixed');
    const reference = page.getByTestId('reference');
    const answer = page.getByTestId('chat-text-answer');
    const checkReply = async (text) => {
      const spans = (root) => root.locator('span').filter({ hasText: text }).last();
      await spans(answer).waitFor();
      await spans(reference.getByTestId('answer')).waitFor();
      const weight = (span) => span.evaluate((el) => Number(getComputedStyle(el).fontWeight));
      assert.ok(await weight(spans(answer)) >= 600);
      assert.equal(await weight(spans(answer)), await weight(spans(reference)));
    };
    await checkReply('Hello');
    for (const area of [mixed, reference]) await area.getByText('**literal**', { exact: true }).waitFor();
    const code = page.getByTestId('chat-text-stable').getByText('this', { exact: true });
    await code.waitFor();
    const original = await code.elementHandle();
    entries = [stable, reply('answer', '**World**'), reply('link', '[unsafe](https://example.com/)')];
    layers[0].fontSize = 19;
    layers[2].radius = 11;
    await press('Refresh replies');
    await checkReply('World');
    await checkPaint(page, false);
    assert.equal(await original.evaluate((el) => el.isConnected && el.style.fontFamily === 'monospace'), true);
    assert.equal(await mixed.getByText('**literal**').count(), 0);
    for (const area of [mixed, reference]) {
      await area.getByText(entries[2].text, { exact: true }).waitFor();
      assert.equal(await area.locator('a, img').count(), 0);
    }
    await checkTranscript(page, async (count) => {
      entries = [reply('stream', '**Streaming**\n\n' + 'A long answer.\n\n'.repeat(count) + 'Part ' + count)];
      await press('Refresh replies');
      await mixed.getByText('Part ' + count, { exact: false }).last().waitFor();
      await mixed.getByText('Streaming', { exact: true }).waitFor();
    });
    entries = [stable];
    const key = await page.getByTestId('key').innerText();
    assert.match(key, /^p-/);
    await expect('screens 1');
    await expect('ready');
    await press('Add screen');
    await expect('screens 2');
    await expect('history 1');
    await expect('can undo');
    const second = await context.newPage();
    // Exercise the fallback for browsers without typed CSS attr().
    await second.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args) => !args.some((arg) => arg.includes('attr(')) && supports(...args);
    });
    await second.goto(url);
    await expect(key, second);
    await checkPaint(second, false);
    await second.getByRole('button', { name: 'Layer', exact: true }).click();
    await checkPaint(second, true);
    await expect('screens 2', second);
    await expect('no undo', second);
    await press('Undo');
    await expect('screens 1');
    await press('Redo');
    await expect('screens 2');
    await press('Move');
    await expect('camera 14 -9 1.25');
    await page.reload();
    await expect('camera 14 -9 1.25');
    const session = await context.newCDPSession(page);
    await Promise.all([page.waitForEvent('load'), session.send('Page.reload', { ignoreCache: true })]);
    await session.detach();
    await expect('camera 14 -9 1.25');
    await expect(key);
    await expect('screens 2');
    await expect('drafts 0');
    await expect('sources idle idle idle 0 0');
    await press('Blank');
    await expect('screens 3');
    await expect('scene 3 ' + key);
    await press('Services');
    await expect('Fixture account');
    await expect('records');
    await expect('Connect this project’s app first.');
    await expect('The editing session ended. Connect again.');
    await expect('loaded 1 of 1');
    assert.equal(subscriptions, 1, 'Refreshing a snapshot must not start another preview subscription');
    assert.equal(operations.size, 18, [...operations].join(', '));
    // Retiring the module releases the theme override and both wheel listeners.
    await scheme('light');
    const marks = await page.locator('studio-marks').elementHandle();
    await press('Close editor');
    await page.locator('studio-marks').waitFor({ state: 'detached' });
    assert.equal(await marks.evaluate((el) => el.childElementCount), 0);
    await page.locator('studio-data').waitFor({ state: 'detached' });
    await page.locator('#ed-scheme-pin').waitFor({ state: 'detached' });
    for (const id of ['chat-drawer', 'native-drawer'])
      await page.getByTestId(id).dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaY: 60 });
    await expect('pans 2');
    const unhandled = await source.evaluate((el) => el.dispatchEvent(
      new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true }),
    ));
    assert.ok(unhandled, 'A retired editor must release its context menu listener');
    assert.equal(await menu.isVisible(), false);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log(errors, await page.locator('body').innerText());
    throw error;
  } finally {
    await context.close();
  }
}

// Exercise the same module bytes that the web publisher ships.
async function checkFrame(page, helper, entry) {
  const previewUrl = helper + '/frame-test';
  await page.route(previewUrl, (route) => route.fulfill({ contentType: 'text/html', body: 'Preview' }));
  const result = await page.evaluate(async ({ previewUrl, entry }) => {
    const { create, setProps, destroy } = await import(entry);
    const node = document.body.appendChild(document.createElement('studio-frame'));
    const props = (url, frameTitle = 'Sample') => JSON.stringify({ previewUrl: url, frameTitle, onboarding: true });
    const events = [];
    let loaded;
    const ready = new Promise((resolve) => { loaded = resolve; });
    const view = create('studio-frame', node, props(previewUrl), (...args) => {
      events.push(args);
      if (args[0] === 'load') loaded();
    });
    await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(Error('Frame load timeout')), 6000))]);
    const frame = node.firstElementChild;
    setProps(view, props(previewUrl, 'Updated'));
    const data = 'exact-design:preview-shown';
    const origin = new URL(previewUrl).origin;
    const send = (source, origin, data) => window.dispatchEvent(new MessageEvent('message', { source, origin, data }));
    send(window, origin, data);
    send(frame.contentWindow, location.origin, data);
    send(frame.contentWindow, origin, 'unrelated');
    send(frame.contentWindow, origin, data);
    const retained = node.firstElementChild === frame;
    const blocked = [location.href, 'javascript:void(0)', 'data:text/html,unsafe', 'https://user@host.test/']
      .every((url) => {
        setProps(view, props(url));
        return !node.firstElementChild;
      });
    setProps(view, props(previewUrl));
    destroy(view);
    node.remove();
    return { events, retained, blocked, empty: !node.firstElementChild, title: frame.title, sandbox: frame.sandbox.value };
  }, { previewUrl, entry });
  assert.deepEqual(result, {
    events: [['load'], ['message', 'exact-design:preview-shown']], retained: true, blocked: true,
    empty: true, title: 'Updated', sandbox: 'allow-scripts allow-same-origin allow-forms',
  });
}
