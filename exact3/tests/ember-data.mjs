import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// Publish only the data bindings, independent of the temporary Studio host
// and of web support for the full app's navigation and graphics.
export async function publishedData(browser) {
  const temp = await mkdtemp(resolve(tmpdir(), 'ember-data-'));
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  try {
    const app = resolve(temp, 'app');
    const site = resolve(temp, 'site');
    await mkdir(app);
    const source = await readFile(new URL('../ember/app.contract', import.meta.url), 'utf8');
    const types = source.match(/^type Profile = [\s\S]*?^type Reply = [\s\S]*?^}/m)?.[0];
    assert.ok(types, 'Expected Ember data types');
    const fixture = await readFile(new URL('ember-data.contract', import.meta.url), 'utf8');
    await writeFile(resolve(app, 'app.contract'), types + '\n\n' + fixture);
    for (const file of ['app.ts', 'app.json'])
      await copyFile(new URL('../ember/' + file, import.meta.url), resolve(app, file));
    execFileSync(resolve('.exact/exact3-target/debug/exact'), ['--static-web', 'build', app, '--out', site], {
      stdio: 'inherit',
    });
    await page.route('https://ember.test/**', (route) => {
      const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      return route.fulfill({ path: resolve(site, path) });
    });
    await page.goto('https://ember.test/');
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
    await page.reload();
    await expect('name', 'Alex');
    await expect('water', '7');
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

// Exercise the actual comparison host with a pre-migration v1 record.
// Two unrelated tabs should be able to log the same food at the same time.
export async function sharedJournal(browser, origin) {
  const context = await browser.newContext({ timezoneId: 'UTC', reducedMotion: 'reduce' });
  context.setDefaultTimeout(8000);
  const key = 'app:/data/ember.json';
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
    const pages = await Promise.all([context.newPage(), context.newPage()]);
    await context.addInitScript(({ key, existing }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(existing));
    }, { key, existing });
    await Promise.all(pages.map(async (page) => {
      await page.clock.setFixedTime(new Date('2024-02-29T19:00:00Z'));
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
      const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
      assert.deepEqual(stored.entries.map((e) => e.id), [
        'existing', today + '-dinner-pizza-1', today + '-dinner-pizza-2',
      ]);
      assert.deepEqual({ ...stored, entries: stored.entries.slice(0, 1) }, existing);
    }
  } finally {
    await context.close();
  }
}
