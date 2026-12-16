import assert from 'node:assert/strict';
import { mountPublication } from './publication.mjs';

// A real pointer press must not reach the control. A locator click would
// wait for it to become actionable, missing the startup window entirely.
async function blocked(page, id, path = '/') {
  assert.equal(await page.locator('[popover="auto"]:not(:popover-open):visible').count(), 0);
  const button = page.getByTestId(id);
  await button.waitFor({ state: 'attached' });
  assert.ok(await button.evaluate(node => !!node.closest('[inert]')), id);
  await button.evaluate(node => node.focus());
  assert.equal(await button.evaluate(node => node.matches(':focus')), false, id);
  const box = await button.boundingBox();
  assert.ok(box, id);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(new URL(page.url()).pathname, path);
}

export async function startup(browser, studio, ember) {
  // Inspect the actual prerender while the publisher cannot run any script.
  const cold = await browser.newPage({ javaScriptEnabled: false });
  try {
    await cold.goto(studio);
    await blocked(cold, 'new-screen');
    await cold.goto(ember);
    await blocked(cold, 'tab-diary');
  } finally {
    await cold.close();
  }

  const page = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    // Pause registration, then the first document reply. Use the real worker
    // and workspace instead of replacing either with a fixture.
    await page.addInitScript(() => {
      const worker = navigator.serviceWorker;
      const register = worker.register.bind(worker);
      worker.register = async (...args) => {
        await new Promise(resolve => { window.startWorker = resolve; });
        return register(...args);
      };
      const request = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await request(...args);
        if (new URL(response.url).pathname === '/_studio/document' && !window.showDocument)
          await new Promise(resolve => { window.showDocument = resolve; });
        return response;
      };
    });
    await page.goto(studio);
    await page.waitForFunction(() => !!window.startWorker);
    await page.getByRole('status').filter({ hasText: 'Opening workspace' }).waitFor();
    await blocked(page, 'add-screen');
    await page.evaluate(() => window.startWorker());
    await page.waitForFunction(() => !!window.showDocument);
    await blocked(page, 'add-screen');
    await page.evaluate(() => window.showDocument());
    await page.getByRole('button', { name: 'Description', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    await page.getByTestId('add-screen').click();
    await page.getByTestId('new-screen-name').fill('Ready');
    assert.equal(await page.getByTestId('new-screen-name').inputValue(), 'Ready');
  } finally {
    await page.close();
  }

  const unavailable = await browser.newPage();
  try {
    await unavailable.addInitScript(() => {
      navigator.serviceWorker.register = async () => { throw Error('Registration blocked'); };
    });
    await unavailable.goto(studio);
    const alert = unavailable.getByRole('alert').filter({ hasText: 'could not open local storage' });
    await alert.waitFor();
    assert.ok(await alert.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), 'The workspace must not cover the storage error');
    await blocked(unavailable, 'add-screen');
  } finally {
    await unavailable.close();
  }
}

// Hold delivery of the real IndexedDB connection until after the first paint.
// The database, transaction and journal view still run normally.
export async function journalStartup(browser, origin, site) {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  try {
    if (site) await mountPublication(page, site);
    await page.addInitScript(() => {
      // WebKit can recreate the indexedDB wrapper between script loads.
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        const request = open.apply(this, args);
        if (args[0] === 'dev.exactdesign.ember') {
          request.addEventListener('success', event => {
            event.stopImmediatePropagation();
            window.openJournal = () => request.onsuccess(event);
          }, { capture: true });
        }
        return request;
      };
    });
    await page.goto(origin);
    await page.waitForFunction(() => !!window.openJournal);
    await blocked(page, 'tab-diary');
    await blocked(page, 'fab-today');
    await page.evaluate(() => window.openJournal());
    await page.locator('[role="tablist"]:not([inert])').waitFor();
    assert.equal(new URL(page.url()).pathname, '/');

    for (const [path, parent] of [['/diary/add', '/diary'], ['/activity/log', '/activity']]) {
      await page.goto(origin + path);
      await page.waitForFunction(() => !!window.openJournal);
      await page.getByRole('status').filter({ hasText: 'Opening your journal' }).waitFor();
      await blocked(page, 'tab-profile', path);
      assert.equal(await page.locator('[data-sheet]').count(), 0);
      await page.evaluate(() => window.openJournal());
      const dialog = page.getByRole('dialog', { name: path === '/diary/add' ? 'Add to Dinner' : 'Log workout' });
      await dialog.locator('header h1:focus').waitFor();
      await page.keyboard.press('Tab');
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
      await page.keyboard.press('Escape');
      await page.waitForURL(origin + parent);
      await page.getByTestId('tab-profile').click();
      await page.waitForURL(origin + '/profile');
    }

    // A preview that finishes loading while its host is in use must not
    // move keyboard focus into the frame.
    if (site) {
      await page.route(origin + '/host', route => route.fulfill({
        contentType: 'text/html',
        body: '<button>Preview</button><iframe src="/diary/add"></iframe>',
      }));
      await page.goto(origin + '/host');
      const host = page.getByRole('button', { name: 'Preview' });
      await host.focus();
      const frame = page.frames().find(f => f.url() === origin + '/diary/add');
      await frame.waitForFunction(() => !!window.openJournal);
      await frame.evaluate(() => window.openJournal());
      await frame.getByRole('dialog').waitFor();
      assert.ok(await host.evaluate(el => el.matches(':focus')));
    }
  } finally {
    await page.close();
  }
}
