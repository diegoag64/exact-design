import { mountPublication, publishedOrigin } from './publication.mjs';
import { cli } from '../sdk.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// Publish only the data bindings, independent of the temporary Studio host
// and of web support for the full app's navigation and graphics.
export async function publishedData(browser, fullSite) {
  const temp = await mkdtemp(resolve(tmpdir(), 'ember-data-'));
  const page = await browser.newPage({ timezoneId: 'UTC', reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  try {
    const app = resolve(temp, 'app');
    const site = resolve(temp, 'site');
    await mkdir(app);
    const source = await readFile(new URL('../ember/app.contract', import.meta.url), 'utf8');
    const types = source.match(/^type Profile = [\s\S]*?^type Board = [\s\S]*?^}/m)?.[0];
    assert.ok(types, 'Expected Ember data types');
    const fixture = await readFile(new URL('ember-data.contract', import.meta.url), 'utf8');
    await writeFile(resolve(app, 'app.contract'), types + '\n\n' + fixture);
    for (const file of ['app.ts', 'app.json'])
      await copyFile(new URL('../ember/' + file, import.meta.url), resolve(app, file));
    await cp(new URL('../ember/modules', import.meta.url), resolve(app, 'modules'), { recursive: true });
    execFileSync(cli, ['--static-web', 'build', app, '--out', site], {
      stdio: 'inherit',
    });
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await mountPublication(page, site);
    await page.goto(publishedOrigin);
    const expect = async (id, text) => {
      await page.waitForFunction(
        ([id, value]) => document.querySelector('[data-testid="' + id + '"]')?.textContent === value,
        [id, text], { timeout: 5000 },
      );
    };
    const press = (name) => page.getByRole('button', { name, exact: true }).click();
    await expect('label', 'Wednesday, November 11');
    await expect('found', '1');
    await expect('water', '5');
    await expect('energy', '1259');
    await press('Drink');
    await expect('water', '7');
    await press('Add');
    await expect('energy', '1799');
    await press('Train');
    await expect('steps', '8992');
    await press('Profile');
    await expect('name', 'Alex');
    // Replace this publication with a different plan on the same origin.
    // The complete app must reopen the fixture's data and vice versa.
    await page.unrouteAll();
    await mountPublication(page, fullSite);
    await page.goto(publishedOrigin);
    await page.getByTestId('water-count').filter({ hasText: '7 of 8' }).first().waitFor();
    await page.getByTestId('water-less').first().click();
    await page.getByTestId('water-count').filter({ hasText: '6 of 8' }).first().waitFor();
    await page.unrouteAll();
    await mountPublication(page, site);
    await page.reload();
    await expect('name', 'Alex');
    await expect('water', '6');
    await expect('steps', '8992');
    await expect('energy', '1799');
    await press('Remove');
    await expect('energy', '1259');
    await press('Reset');
    await expect('name', 'Sam');
    await expect('water', '5');
    await expect('steps', '7842');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await rm(temp, { recursive: true, force: true });
  }
}

// Exercise each host with its own pre-migration v1 record.
// Two unrelated tabs should be able to log the same food at the same time.
export async function sharedJournal(browser, origin, site) {
  const context = await browser.newContext({ timezoneId: 'UTC', reducedMotion: 'reduce' });
  context.setDefaultTimeout(8000);
  const key = site ? 'exact:persist:v1:ea06ffab116f:journal' : 'app:/data/ember.json';
  const today = '2024-02-29';
  const existing = {
    v: 1, seeded: today,
    profile: {
      name: 'Jo', goal: 'maintain', weight: 72, target: 72, height: 175, age: 29,
      activity: 'moderate', calories: 2200, protein: 150, carbs: 240, fat: 70,
      steps: 10000, water: 8, onboarded: true,
    },
    entries: [{ id: 'existing', day: today, meal: 'lunch', food: 'apple' }],
    water: { [today]: 3 }, moves: { [today]: { steps: 500, active: 40, exercise: 5 } },
    weights: [{ day: today, kg: 72 }], sessions: [],
  };
  try {
    await context.clock.setFixedTime(new Date('2024-02-29T19:00:00Z'));
    const pages = await Promise.all([context.newPage(), context.newPage()]);
    const raw = JSON.stringify(existing);
    const legacy = site ? JSON.stringify(raw) : raw;
    await context.addInitScript(({ key, legacy }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, legacy);
    }, { key, legacy });
    await Promise.all(pages.map(async (page) => {
      if (site) await mountPublication(page, site);
      await page.goto(origin);
      await page.getByTestId('water-count').filter({ hasText: '3 of 8' }).first().waitFor();
      await page.getByTestId('add-dinner').first().click();
      await page.getByTestId('food-pizza').first().waitFor();
    }));
    await Promise.all(pages.map((p) => p.getByTestId('food-pizza').first().click()));
    for (const page of pages) {
      await page.getByTestId('food-pizza').first().waitFor({ state: 'detached' });
      await page.getByTestId('tab-today').first().click();
      const dinner = page.getByTestId('meal-kcal-dinner').filter({ hasText: '1,080' }).first();
      await dinner.waitFor();
      await page.reload();
      await dinner.waitFor();
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), legacy);
      const stored = await readJournal(page);
      assert.deepEqual(stored.entries.map((e) => e.id), [
        'existing', today + '-dinner-pizza-e1', today + '-dinner-pizza-e2',
      ]);
      assert.deepEqual({ ...stored, entries: stored.entries.slice(0, 1) }, { ...existing, entrySequence: 2 });
    }
    // Both input events in one JS turn previously shared a stale journal.
    await pages[0].getByTestId('water-more').first().evaluate((el) => { el.click(); el.click(); });
    for (const page of pages) await page.getByTestId('water-count').filter({ hasText: '5 of 8' }).first().waitFor();

    // A tab that missed a notification still holds the first pizza's remove
    // button. Replaying that click must not remove its replacement.
    const writer = pages[0];
    const stale = await context.newPage();
    if (site) await mountPublication(stale, site);
    await stale.addInitScript(() => { delete window.BroadcastChannel; });
    await stale.goto(origin + '/diary');
    const first = 'remove-' + today + '-dinner-pizza-e1';
    const replacement = 'remove-' + today + '-dinner-pizza-e3';
    await stale.getByTestId(first).waitFor();
    await writer.getByTestId('tab-diary').click();
    await writer.getByTestId(first).click();
    await writer.getByTestId(first).waitFor({ state: 'detached' });
    await writer.reload();
    await writer.getByTestId('diary-add-dinner').click();
    await writer.getByTestId('food-pizza').click();
    await writer.getByTestId(replacement).waitFor();
    await stale.getByTestId(first).evaluate((button) => button.click());
    await stale.getByTestId(replacement).waitFor();
    await stale.reload();
    await stale.getByTestId(replacement).waitFor();
    assert.deepEqual((await readJournal(stale)).entries.map((e) => e.id), [
      'existing', today + '-dinner-pizza-e2', today + '-dinner-pizza-e3',
    ]);
  } finally {
    await context.close();
  }
}

async function readJournal(page) {
  return page.evaluate(async () => {
    const request = (req) => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await request(indexedDB.open('dev.exactdesign.ember'));
    const tx = db.transaction(['header', 'entries']);
    const [header, rows] = await Promise.all([
      request(tx.objectStore('header').get('current')),
      request(tx.objectStore('entries').getAll()),
    ]);
    db.close();
    if (!header) return null;
    const entries = new Map(rows.map((e) => [e.id, e]));
    if (entries.size !== header.order.length) throw Error('Detached rows in journal');
    return { ...header.fields, entries: header.order.map((id) => entries.get(id)) };
  });
}

export async function storageMigration(browser, site) {
  const open = async (seed = {}) => {
    const context = await browser.newContext({ timezoneId: 'UTC', reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await mountPublication(page, site);
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await page.addInitScript((seed) => {
      for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value);
    }, seed);
    await page.goto(publishedOrigin);
    return page;
  };
  const key = 'app:/data/ember.json';
  const slot = 'exact:persist:v1:ea06ffab116f:journal';
  const water = (page, n) => page.getByTestId('water-count').filter({ hasText: n + ' of 8' }).first().waitFor();
  const tap = (page, id) => page.getByTestId(id).first().click();
  let page = await open();
  try {
    await tap(page, 'water-more');
    await water(page, 6);
    const sample = await readJournal(page);
    // The stale tab misses the other tab's notification. This forces a
    // revision conflict even if the browser serializes all input events.
    const stale = await page.context().newPage();
    await stale.addInitScript(() => { delete window.BroadcastChannel; });
    await mountPublication(stale, site);
    await stale.goto(publishedOrigin);
    await water(stale, 6);
    await tap(page, 'water-more');
    await water(page, 7);
    await stale.getByTestId('water-more').first().evaluate((el) => el.click());
    await water(stale, 8);
    await stale.close();
    await tap(page, 'tab-diary');
    await page.evaluate(() => {
      for (const food of ['apple', 'almonds'])
        document.querySelector('[data-testid="remove-2026-11-11-snacks-' + food + '"]').click();
    });
    await page.getByTestId('diary-kcal').filter({ hasText: '990' }).first().waitFor();
    await page.reload();
    await page.getByTestId('diary-kcal').filter({ hasText: '990' }).first().waitFor();
    await page.context().close();

    const rows = Array.from({ length: 4999 }, (_, i) => ({
      id: 'past-' + i, day: '2020-01-01', meal: 'lunch', food: 'apple',
    }));
    const large = JSON.stringify({ ...sample, entries: rows });
    assert.ok(large.length > 65536);
    page = await open({ [key]: large });
    await water(page, 6);
    await tap(page, 'add-dinner');
    await tap(page, 'food-pizza');
    await page.getByTestId('meal-kcal-dinner').filter({ hasText: '540' }).first().waitFor();
    await page.reload();
    await water(page, 6);
    const full = await readJournal(page);
    assert.equal(full.entries.length, 5000);
    assert.deepEqual(full.entries.slice(0, -1), rows);
    await tap(page, 'add-dinner');
    await tap(page, 'food-pizza');
    await page.getByText('Your diary is full.').waitFor();
    assert.equal((await readJournal(page)).entries.length, 5000);
    await page.context().close();

    // Same profile, counts and last day. Only yesterday's water differs.
    const earlier = '2026-11-10';
    const alternate = { ...sample, water: { ...sample.water, [earlier]: 3 } };
    page = await open({ [key]: JSON.stringify(sample), [slot]: JSON.stringify(JSON.stringify(alternate)) });
    await page.getByRole('button', { name: /2026-11-10 · 8 of 8 glasses/ }).waitFor();
    await page.getByRole('button', { name: /2026-11-10 · 3 of 8 glasses/ }).click();
    await water(page, 6);
    await page.reload();
    await water(page, 6);
    assert.deepEqual(await readJournal(page), alternate);

    // Abort after writes have been requested. The previous revision and
    // every meal row must survive, and Add Food must stay open for retry.
    const failNextWrite = () => page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name === 'header') {
          IDBObjectStore.prototype.put = put;
          this.transaction.abort();
        }
        return request;
      };
    });
    await failNextWrite();
    await tap(page, 'water-more');
    await page.getByTestId('storage-error').waitFor();
    await water(page, 6);
    await tap(page, 'add-dinner');
    await page.getByTestId('food-pizza').first().waitFor();
    assert.equal(await page.getByTestId('add-error').count(), 0);
    await failNextWrite();
    await tap(page, 'food-pizza');
    await page.getByTestId('add-error').filter({ hasText: /Could not save/ }).waitFor();
    assert.deepEqual(await readJournal(page), alternate);
    await tap(page, 'food-pizza');
    await page.getByTestId('meal-kcal-dinner').filter({ hasText: '540' }).first().waitFor();
    assert.equal((await readJournal(page)).entries.length, alternate.entries.length + 1);
    await page.context().close();

    // An unreadable slot cannot silently select the other copy, or stop
    // the user recovering it. A failed import must still be retryable.
    const mixed = { [key]: JSON.stringify(sample), [slot]: '{bad' };
    page = await open(mixed);
    const choose = page.getByRole('button', { name: /Preview/ });
    await page.getByRole('alert').filter({ hasText: 'readable journal' }).waitFor();
    await choose.waitFor();
    assert.equal(await readJournal(page), null);
    await failNextWrite();
    await choose.click();
    await page.getByTestId('storage-error').waitFor();
    assert.equal(await readJournal(page), null);
    await tap(page, 'retry-journal');
    await choose.click();
    await water(page, 6);
    assert.deepEqual(await readJournal(page), sample);
    for (const [name, value] of Object.entries(mixed))
      assert.equal(await page.evaluate(k => localStorage.getItem(k), name), value);
    await page.context().close();

    page = await open({ [key]: '{bad' });
    await page.getByTestId('storage-error').waitFor();
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), '{bad');
    assert.equal(await readJournal(page), null);
    await tap(page, 'retry-journal');
    await page.getByTestId('storage-error').waitFor();
    assert.equal(await readJournal(page), null);
    await page.evaluate(({ key, sample }) => localStorage.setItem(key, JSON.stringify(sample)), { key, sample });
    await tap(page, 'retry-journal');
    await water(page, 6);
    assert.deepEqual(await readJournal(page), sample);

    // Abort a refresh after startup. No other tab has written anything,
    // so the retry must re-enable controls even at the same revision.
    const failRefresh = () => page.evaluate(() => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        const request = get.apply(this, args);
        if (this.name === 'header') {
          IDBObjectStore.prototype.get = get;
          this.transaction.abort();
        }
        return request;
      };
      window.dispatchEvent(new Event('focus'));
    });
    await failRefresh();
    await page.getByTestId('storage-error').waitFor();
    await tap(page, 'retry-journal');
    await tap(page, 'water-more');
    await water(page, 7);
    assert.deepEqual(await readJournal(page), { ...sample, water: { ...sample.water, '2026-11-11': 7 } });

    // A second tab can keep writing while the first tab is blocked.
    await failRefresh();
    await page.getByTestId('storage-error').waitFor();
    const other = await page.context().newPage();
    await mountPublication(other, site);
    await other.goto(publishedOrigin);
    await water(other, 7);
    await tap(other, 'water-more');
    await water(other, 8);
    await tap(page, 'retry-journal');
    await water(page, 8);
    await tap(page, 'water-less');
    await water(other, 7);
    await page.context().close();

    page = await browser.newPage();
    await mountPublication(page, site);
    await page.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = () => {
        IDBFactory.prototype.open = open;
        throw new DOMException('Disabled', 'SecurityError');
      };
    });
    await page.goto(publishedOrigin);
    await page.getByTestId('storage-error').waitFor({ timeout: 6000 });
    assert.ok(await page.getByTestId('water-more').first().evaluate((el) => !!el.closest('[inert]')));
    await tap(page, 'retry-journal');
    await tap(page, 'water-more');
    await water(page, 6);
  } finally {
    await page.context().close();
  }
}
