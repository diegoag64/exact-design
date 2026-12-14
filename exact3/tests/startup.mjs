import assert from 'node:assert/strict';

// A real pointer press must not reach the control. A locator click would
// wait for it to become actionable, missing the startup window entirely.
async function blocked(page, id) {
  assert.equal(await page.locator('[popover="auto"]:not(:popover-open):visible').count(), 0);
  const button = page.getByTestId(id);
  await button.waitFor({ state: 'attached' });
  assert.ok(await button.evaluate(node => !!node.closest('[inert]')), id);
  await button.evaluate(node => node.focus());
  assert.equal(await button.evaluate(node => node.matches(':focus')), false, id);
  const box = await button.boundingBox();
  assert.ok(box, id);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(new URL(page.url()).pathname, '/');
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
