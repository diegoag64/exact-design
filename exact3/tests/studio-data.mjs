import assert from 'node:assert/strict';

export async function studioData(browser, studio, helper) {
  const context = await browser.newContext();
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
    await page.goto(url);
    await expect('Add screen');
    const key = await page.getByTestId('key').innerText();
    assert.match(key, /^p-/);
    await expect('screens 1');
    await expect('ready');
    await press('Add screen');
    await expect('screens 2');
    await expect('history 1');
    await expect('can undo');
    const second = await context.newPage();
    await second.goto(url);
    await expect(key, second);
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
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log(errors, await page.locator('body').innerText());
    throw error;
  } finally {
    await context.close();
  }
}
