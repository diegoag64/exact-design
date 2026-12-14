import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { probe } from './studio-probes.mjs';

export async function studioSettings(browser, studio) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  try {
    // Seed a clean origin before Studio's first script reads settings.
    await page.goto(studio + '/studio-worker.js');
    await page.evaluate(() => {
      const old = { studioTheme: 'dark', screenTheme: 'dark', previewBlur: false, planView: true, px: 432, py: 123, zoom: 1.5 };
      for (const [key, value] of Object.entries(old)) localStorage.setItem('state:' + key, JSON.stringify(value));
      localStorage.setItem('exact:persist:v1:1458b33ae464:screenTheme', '"light"');
    });
    await page.goto(studio);
    const editor = page.getByTestId('editor');
    await page.getByTestId('layer-title').waitFor();
    for (const [key, value] of Object.entries({
      studioTheme: 'dark', screenTheme: 'light', previewBlur: false, planView: true, px: 432, py: 123, zoom: 1.5,
    })) assert.equal(await editor.getAttribute(probe(key)), String(value), key);
    await page.getByTestId('toggle-plan').click();
    await page.locator('[data-testid="editor"][data-plan-view="off"]').waitFor();
    await page.reload();
    await page.getByTestId('layer-title').waitFor();
    assert.equal(await editor.getAttribute('data-plan-view'), 'off');
    assert.equal(await page.evaluate(() => localStorage.getItem('state:planView')), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('exact:settings:dev.exactdesign.studio:1:planView')), 'false');
  } finally {
    await page.context().close();
  }
}

// Drive Studio's preview subscription so a measurement only passes if the
// helper accepts it for this frame's route, dimensions and list sample.
async function autoFrame(page, helper, ember, listRows) {
  const id = 'sample-' + listRows;
  const response = await fetch(helper + '/previews', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify([{ id, url: ember + '/', width: 390, height: 500, auto: true, listRows }]),
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200);
  const input = Readable.fromWeb(response.body);
  const lines = createInterface({ input });
  try {
    let opened = false;
    for await (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const [frame] = JSON.parse(line.slice(5)).frames;
      if (!opened) {
        opened = true;
        await page.goto(frame.previewSource);
      }
      if (frame.ready && frame.height > 500) return;
    }
    assert.fail('Missing auto height for sample ' + listRows);
  } finally {
    lines.close();
    input.destroy();
  }
}

export async function publishedCanvas(browser, helper, ember, build) {
  const page = await browser.newPage({ viewport: { width: 390, height: 500 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  try {
    for (const rows of [5, 10, 20, 0]) await autoFrame(page, helper, ember, rows);
    // Navigate away from the entry route before loading the held build.
    await page.getByTestId('tab-activity').first().click();
    await page.getByTestId('hourly').waitFor();
    // Trigger one live rebuild without writing to the demo source. The new
    // document must retain both the current route and the original frame.
    const oldBuild = await page.evaluate(() => window.__exactDesignBuild);
    await page.route('**/__dev/digest', route => route.fulfill({ body: 'rebuilt' }), { times: 1 });
    await page.waitForFunction(old => window.__exactDesignBuild && window.__exactDesignBuild !== old, oldBuild);
    const entry = new URL(await page.evaluate(() => window.__exactDesignEntry));
    assert.equal(entry.pathname, '/activity');
    assert.equal(entry.searchParams.get('__ed_frame'), 'sample-0');
    await page.getByTestId('hourly').waitFor();
    await page.evaluate(async (id) => {
      const { compare } = await import('/__exact_design/compare-client.js');
      compare(id, true);
    }, build);
    const before = page.locator('iframe[data-ed-before][data-ready="true"]');
    await before.waitFor();
    const url = new URL(await before.getAttribute('src'));
    assert.equal(url.pathname, '/activity');
    for (const [key, value] of Object.entries({
      frame: 'sample-0-before', canvas: '1', full: '1', height: '500', rows: '0', before: build,
    })) assert.equal(url.searchParams.get('__ed_' + key), value, key);
    await before.contentFrame().getByTestId('hourly').nth(1).waitFor();
    await page.evaluate(() => window.postMessage({
      kind: 'exact-design:preview-detail', scheme: 'dark', plan: true,
    }, '*'));
    await before.contentFrame().locator('#ed-scheme-pin').waitFor({ state: 'attached' });
    await before.contentFrame().locator('#ed-plan svg').first().waitFor({ state: 'attached' });
  } finally {
    await page.context().close();
  }
}

export async function sharedControls(browser, ember) {
  const context = await browser.newContext({ timezoneId: 'UTC', reducedMotion: 'reduce' });
  context.setDefaultTimeout(10000);
  try {
    const pages = [];
    for (let i = 0; i < 3; i++) {
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
      const route = i === 2 ? '/diary' : '/diary/add';
      await page.goto(ember + route + '?__ed_frame=diary-' + i);
      await page.getByTestId(i === 2 ? 'day-10' : 'food-search').first().waitFor();
      pages.push(page);
    }
    const [a, b, source] = pages;
    const click = (id) => source.getByTestId(id).first().click();
    await click('day-10');
    await click('diary-add-dinner');
    await source.getByTestId('food-search').fill('pizza');
    for (const peer of [a, b]) {
      await peer.waitForFunction(() => document.querySelector('[data-testid="food-search"]')?.value === 'pizza');
      // A receiving peer must never re-publish partially applied fields.
      await peer.evaluate(() => {
        window.echoes = [];
        const post = BroadcastChannel.prototype.postMessage;
        BroadcastChannel.prototype.postMessage = function (packet) {
          if (this.name.startsWith('ember-controls:') && packet.values && !packet.to)
            window.echoes.push(packet.values);
          return post.call(this, packet);
        };
      });
    }
    await click('add-cancel');
    await click('day-11');
    await click('diary-add-breakfast');
    await source.getByTestId('food-search').waitFor();
    // The initiating frame clears the field immediately. Wait for the new
    // meal to reach both peers before checking for a stale search echo.
    for (const peer of [a, b]) {
      await peer.locator('[data-testid="meal-pick-breakfast"][aria-checked="true"]').waitFor();
      assert.deepEqual(await peer.evaluate(() => window.echoes), []);
      assert.equal(await peer.getByTestId('food-search').inputValue(), '');
    }
    assert.equal(await source.getByTestId('food-search').inputValue(), '');
  } finally {
    await context.close();
  }
}
