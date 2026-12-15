import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function rebuild(browser, ember) {
  const dir = process.env.TEST_EMBER_DIR;
  assert.match(basename(dir), /^design-test-ember-/);
  const css = resolve(dir, 'modules/web/ember.css');
  const code = resolve(dir, 'app.contract');
  const original = await readFile(css, 'utf8');
  const source = await readFile(code, 'utf8');
  const digest = async () => (await fetch(ember + '/__dev/digest')).text();
  const version = await digest();
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  async function waitFor(state, expected) {
    for (let i = 0; i < 450; i++) {
      const status = await (await fetch(ember + '/__dev/status')).json();
      if (status.state === state && await digest() === expected) return;
      await delay(200);
    }
    assert.fail('Ember did not reach ' + state + ' with version ' + expected);
  }
  try {
    await page.goto(ember + '/?__ed_frame=rebuild');
    await page.getByTestId('tab-activity').first().click();
    await page.getByTestId('hourly').waitFor();
    await writeFile(css, original + '\n:root { --rebuild-test: updated }\n');
    await page.waitForFunction(() => getComputedStyle(document.documentElement)
      .getPropertyValue('--rebuild-test').trim() === 'updated', null, { timeout: 90000 });
    const changed = await digest();
    assert.notEqual(changed, version);
    const entry = new URL(await page.evaluate(() => window.__exactDesignEntry));
    assert.equal(entry.pathname, '/activity');
    assert.equal(entry.searchParams.get('__ed_frame'), 'rebuild');
    await writeFile(code, source + '\ninvalid syntax\n');
    await waitFor('failed', changed);
    await page.reload();
    await page.getByTestId('hourly').waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement)
      .getPropertyValue('--rebuild-test').trim()), 'updated');
  } finally {
    await page.context().close();
    await Promise.all([writeFile(code, source), writeFile(css, original)]);
    await waitFor('ready', version);
  }
}
