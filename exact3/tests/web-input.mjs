import assert from 'node:assert/strict';
import { mountPublication } from './publication.mjs';

export async function studioShortcuts(browser, studio) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const id = name => page.getByTestId(name);
  const pressed = name => id(name).and(page.locator('[aria-pressed="true"]')).waitFor();
  const title = value => page.waitForFunction(expected =>
    document.querySelector('[data-testid="text-content"]')?.value === expected, value);
  // Playwright's keyboard uses a US layout. Supply the key/code pairs a
  // browser reports with a Russian layout and observe actual Studio actions.
  const key = (key, code, modifiers = {}) => page.evaluate(init =>
    !document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true, cancelable: true, ...init,
    })), { key, code, ...modifiers });
  try {
    await page.goto(studio);
    await id('layer-title').click();
    await id('text-content').waitFor();
    await page.keyboard.press('h');
    await pressed('hand-tool');
    await page.keyboard.press('v');
    await pressed('select-tool');
    assert.equal(await key('р', 'KeyH', { isComposing: true }), false);
    assert.equal(await key('р', 'KeyH', { altKey: true }), false);
    assert.equal(await key('р', 'KeyH'), true);
    await pressed('hand-tool');
    assert.equal(await key('м', 'KeyV'), true);
    await pressed('select-tool');
    await page.keyboard.press('Shift+p');
    await pressed('toggle-plan');
    await page.keyboard.press('Shift+p');
    await id('toggle-plan').and(page.locator('[aria-pressed="false"]')).waitFor();

    const field = id('text-content');
    const original = await field.inputValue();
    await field.fill('A new ');
    await field.press('h');
    assert.equal(await key('р', 'KeyH'), false);
    assert.equal(await key('я', 'KeyZ', { ctrlKey: true }), false);
    assert.equal(await field.inputValue(), 'A new h');
    assert.equal(await id('hand-tool').getAttribute('aria-pressed'), 'false');
    await field.fill('A new heading');
    await field.press('Tab');
    await id('undo').filter({ visible: true }).and(page.locator(':enabled')).waitFor();
    await id('select-tool').focus();
    for (const modifier of ['Control', 'Meta']) {
      await page.keyboard.press(modifier + '+z');
      await title(original);
      await page.keyboard.press(modifier + '+Shift+z');
      await title('A new heading');
    }
    await page.keyboard.press('Control+s');
    await id('save-status').filter({ hasText: /^Saved$/ }).waitFor();
    // A Latin layout that swaps Y and Z must retain its logical shortcuts.
    assert.equal(await key('y', 'KeyZ', { ctrlKey: true }), false);
    await page.setViewportSize({ width: 650, height: 900 });
    await id('save').waitFor({ state: 'hidden' });
    for (const name of ['undo', 'redo', 'save']) {
      assert.equal(await id(name).count(), 1);
      assert.equal(await id(name).isVisible(), false);
    }
    await id('preview').click();
    await id('close-preview').waitFor();
    assert.equal(await key('я', 'KeyZ', { ctrlKey: true }), false);
    await page.keyboard.press('Escape');
    await id('close-preview').waitFor({ state: 'detached' });
    await id('select-tool').focus();
    assert.equal(await key('Я', 'KeyZ', { metaKey: true, shiftKey: true }), false);
    await page.keyboard.press('Control+z');
    await id('redo').and(page.locator(':enabled')).waitFor({ state: 'attached' });
    assert.equal(await key('Я', 'KeyZ', { metaKey: true, shiftKey: true }), true);
    await id('redo').and(page.locator(':disabled')).waitFor({ state: 'attached' });
    assert.equal(await key('я', 'KeyZ', { ctrlKey: true }), true);
    await id('redo').and(page.locator(':enabled')).waitFor({ state: 'attached' });
    await page.keyboard.press('Control+Shift+z');
    await id('redo').and(page.locator(':disabled')).waitFor({ state: 'attached' });
    await id('save-status').waitFor({ state: 'hidden' });
    assert.equal(await key('ы', 'KeyS', { ctrlKey: true }), true);
    await id('save-status').filter({ hasText: /^Saved$/ }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await title('A new heading');
    await page.reload();
    await id('layer-title').click();
    await title('A new heading');
  } finally {
    await page.context().close();
  }
}

async function checkFocusRing(control) {
  const ring = await control.evaluate(el => {
    const style = getComputedStyle(el.matches('input') ? el.parentElement : el);
    return [el.matches(':focus-visible'), style.outlineStyle, style.outlineWidth, style.outlineOffset];
  });
  assert.deepEqual(ring, [true, 'solid', '2px', '2px']);
}

export async function emberInput(browser, origin, site) {
  const page = await browser.newPage({
    hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce', timezoneId: 'UTC',
  });
  try {
    if (site) await mountPublication(page, site);
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await page.goto(origin);
    const id = name => page.getByTestId(name);
    const tabs = page.getByRole('tab');
    const stops = () => tabs.evaluateAll(nodes => nodes.filter(n => n.tabIndex === 0).map(n => n.dataset.testid));
    await page.locator('[role="tablist"]:not([inert])').waitFor();
    assert.deepEqual(await stops(), ['tab-today']);
    // Compare the module's SVG ring and its Contract card after live preference changes.
    const expectMotion = (ring, card) => page.waitForFunction(([ring, card]) => {
      const energy = document.querySelector('[data-testid="energy"]');
      const arc = energy?.querySelector('circle[stroke-dashoffset]');
      return arc && getComputedStyle(arc).animationName === ring && getComputedStyle(energy).animationName === card;
    }, [ring, card], { timeout: 5000 });
    await expectMotion('none', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
    await expectMotion('ringIn', 'rise');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectMotion('none', 'none');
    await id('tab-today').focus();
    // Explore without activating. One Shift+Tab must leave the entire strip.
    await page.keyboard.press('End');
    assert.ok(await id('tab-profile').evaluate(el => el.matches(':focus')));
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.locator('[role="tablist"]:focus-within').count(), 0);
    await page.keyboard.press('Tab');
    assert.ok(await id('tab-today').evaluate(el => el.matches(':focus')), 'Tab returns to the selected screen');
    assert.deepEqual(await stops(), ['tab-today']);
    for (const [key, name] of [
      ['ArrowRight', 'diary'], ['End', 'profile'], ['Home', 'today'],
      ['ArrowLeft', 'profile'], ['ArrowRight', 'today'], ['ArrowRight', 'diary'],
    ]) {
      await page.keyboard.press(key);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.testid), 'tab-' + name, key);
      assert.deepEqual(await stops(), ['tab-' + name], key);
      assert.equal(await id('tab-today').getAttribute('aria-selected'), 'true');
    }
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/diary');
    const dialog = name => page.getByRole('dialog', { name, exact: true }).waitFor();
    await id('fab-diary').tap();
    await dialog('Add to Dinner');
    await id('add-cancel').focus();
    await page.keyboard.press('Tab');
    await checkFocusRing(id('food-search'));
    await id('meal-pick-breakfast').tap();
    await dialog('Add to Breakfast');
    await id('add-cancel').tap();
    await id('tab-activity').tap();
    await id('log-workout-inline').tap();
    await dialog('Log workout');
    await id('kind-cycle').tap();
    assert.equal(await id('kind-cycle').getAttribute('aria-checked'), 'true');
    await id('log-cancel').tap();
    await id('tab-today').tap();
    await id('add-dinner').tap();
    await id('food-pizza').tap();
    await id('remaining').filter({ hasText: '747' }).waitFor();
    assert.deepEqual(await stops(), ['tab-today']);
  } finally {
    await page.close();
  }
}

export async function studioTouch(browser, studio, ember) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    await page.goto(studio + '/?connect=' + ember + '&name=Ember&viewports=Phone&show=Today&skip=1');
    await page.getByTestId('edit-app').tap();
    await page.getByTestId('element-0').tap();
    assert.match(await page.getByTestId('design-source').innerText(), /app\.contract:\d+/);
  } finally {
    await page.close();
  }
}

export async function studioPreviewFocus(browser, studio, ember) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  const get = id => page.getByTestId(id);
  const dialog = page.getByRole('dialog', { name: /^Preview · .+/ });
  async function open() {
    await get('preview').focus();
    await page.keyboard.press('Enter');
    await dialog.waitFor();
    assert.ok(await dialog.evaluate(el => el.matches(':modal')));
    assert.ok(await get('close-preview').evaluate(el => el.matches(':focus')));
  }
  async function closed() {
    await get('live-screen').waitFor({ state: 'detached' });
    await page.locator('[data-testid="preview"]:focus').waitFor();
  }
  try {
    await page.goto(studio + '/?connect=' + ember + '&name=Ember&viewports=Phone&show=Today&skip=1');
    await get('edit-app').waitFor();
    await get('canvas-loading').waitFor({ state: 'detached' });
    await open();
    await get('preview').evaluate(el => el.focus());
    assert.ok(await get('close-preview').evaluate(el => el.matches(':focus')));
    await page.keyboard.press('Escape');
    await closed();

    await open();
    const frame = get('live-screen').locator('iframe[title="Live app preview"]').contentFrame();
    await frame.getByTestId('water-count').filter({ hasText: '5 of 8' }).first().waitFor();
    // Exercise sequential navigation across the frame boundary. Focusing
    // controls directly would also pass if the frame were skipped by Tab.
    // macOS WebKit skips ordinary buttons with plain Tab by default.
    const tab = process.platform === 'darwin' && browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
    async function tabTo(target, key = tab) {
      const path = [];
      for (let i = 0; i < 32; i++) {
        await page.keyboard.press(key);
        if (await target.evaluate(el => el.matches(':focus'))) return;
        path.push(await frame.locator(':focus').evaluateAll(els => els[0]?.dataset.testid || 'outside'));
      }
      assert.fail(key + ' missed ' + target + ' via ' + path.join(', '));
    }
    await tabTo(frame.getByTestId('water-more').first());
    await page.keyboard.press('Enter');
    await frame.getByTestId('water-count').filter({ hasText: '6 of 8' }).first().waitFor();
    const chromium = browser.browserType().name() === 'chromium';
    if (chromium) {
      // Hold the real traversal past the old two-paint fallback. The browser
      // still owns every history entry and both navigation promises.
      await frame.locator('body').evaluate(() => {
        const traverse = navigation.traverseTo;
        navigation.traverseTo = function (...args) {
          const call = (async () => {
            for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
            return traverse.apply(this, args);
          })();
          return {
            committed: call.then(result => result.committed),
            finished: call.then(result => result.finished),
          };
        };
      });
    }
    await tabTo(frame.getByTestId('add-dinner').first());
    await page.keyboard.press('Enter');
    const sheet = frame.getByRole('dialog', { name: 'Add to Dinner' });
    await sheet.locator('h1:focus').waitFor();
    await page.keyboard.press(tab);
    await sheet.locator('[data-testid="add-cancel"]:focus').waitFor();
    await checkFocusRing(sheet.getByTestId('add-cancel'));
    await page.keyboard.press(tab);
    await sheet.locator('[data-testid="food-search"]:focus').waitFor();
    await checkFocusRing(sheet.getByTestId('food-search'));
    await page.keyboard.type('pizza');
    await sheet.getByTestId('food-pizza').waitFor();
    assert.equal(await sheet.getByTestId('food-search').inputValue(), 'pizza');
    await page.keyboard.press('Escape');
    await frame.getByTestId('add-cancel').waitFor({ state: 'detached' });
    assert.ok(await dialog.isVisible());
    await frame.locator('[data-testid="add-dinner"]:focus').waitFor();
    assert.equal(await frame.locator('body').evaluate(el => el.ownerDocument.location.pathname), '/');
    if (chromium) {
      await frame.locator('body').evaluate(() => navigation.forward().finished.then(() => {}));
      await sheet.waitFor();
      assert.equal(await frame.locator('body').evaluate(() => location.pathname), '/diary/add');
      await frame.locator('body').evaluate(() => navigation.back().finished.then(() => {}));
      await frame.locator('[data-testid="add-dinner"]:focus').waitFor();
    }
    await tabTo(get('close-preview'), 'Shift+' + tab);
    await page.keyboard.press('Enter');
    await closed();

    // A different parent route must also survive dismissal. Keep checking
    // focus return when Studio's Close button is clicked.
    await open();
    await frame.getByTestId('tab-activity').click();
    const workout = frame.getByTestId('log-workout');
    await workout.focus();
    await page.keyboard.press('Enter');
    await frame.getByRole('dialog', { name: 'Log workout' }).locator('h1:focus').waitFor();
    await page.keyboard.press('Escape');
    await frame.locator('[data-testid="log-workout"]:focus').waitFor();
    assert.equal(await frame.locator('body').evaluate(el => el.ownerDocument.location.pathname), '/activity');
    await get('close-preview').click();
    await closed();
  } finally {
    await page.close();
  }
}

export async function setupFocus(browser, studio, ember) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  const get = id => page.getByTestId(id);
  try {
    await page.goto(studio + '/?connect=' + ember + '&name=Ember&show=Today&viewports=Phone');
    await get('onboarding-screen-0').waitFor();
    const title = get('onboarding-title');
    await page.waitForFunction(() => document.activeElement?.dataset.testid === 'onboarding-title');
    assert.ok(await title.evaluate(el => el.closest('header') && el.matches('h1,[role="heading"]')));
    assert.ok(await title.evaluate(el => getComputedStyle(el).outlineStyle !== 'none'));
    await page.keyboard.press('Tab');
    assert.ok(await get('onboarding').evaluate(panel => panel.contains(document.activeElement)));
    await get('onboarding-finish').click();
    await get('canvas-loading').waitFor({ state: 'detached' });
    await get('project-connection').first().click();
    await get('menu-review-project').click();
    await page.waitForFunction(() => document.activeElement?.dataset.testid === 'onboarding-title');
    await page.keyboard.press('Escape');
    await get('onboarding').waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.dataset.testid === 'project-connection');
  } finally {
    await page.context().close();
  }
}

// Keep the remote app and its manifest entirely in this browser context.
export async function setupPreview(browser, studio, helper) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(12000);
  const get = id => page.getByTestId(id);
  const remote = 'https://remote.example';
  const discovery = !!process.env.DISCOVERY_APP;
  try {
    const context = page.context();
    await context.route(helper + '/identify', route => route.fulfill({ json: { state: 'unverified' } }));
    await context.route(helper + '/discover', route => route.fulfill({
      json: { routes: [{ name: 'Home', route: '/' }], error: '', notice: '', bridge: '' },
    }));
    await context.route(remote + '/**', route => route.fulfill({ contentType: 'text/html', body: 'Remote preview' }));
    await page.goto(studio + '/?connect=' + remote + '&name=Remote&show=Home&viewports=Phone');
    await get('onboarding-screen-0').waitFor();
    const notice = get('module-preview-notice').first();
    if (discovery) {
      assert.match(await notice.innerText(), /bun run dev:exact3 --module-previews/);
      assert.equal(await get('onboarding-loading').count(), 0);
      assert.equal(await get('onboarding-frame').count(), 0);
    } else {
      assert.equal(await notice.count(), 0);
      if (process.env.BUILTIN_PREVIEWS !== '1')
        await get('onboarding-frame').locator('iframe').contentFrame().getByText('Remote preview').waitFor();
    }
    await get('onboarding-finish').click();
    await get('onboarding').waitFor({ state: 'detached' });
    await get('canvas-loading').waitFor({ state: 'detached' });
    if (discovery) {
      await notice.waitFor();
      await page.reload();
      await notice.waitFor();
      await get('canvas-loading').waitFor({ state: 'detached' });
      await get('preview').click();
      await get('live-screen').getByTestId('module-preview-notice').waitFor();
    } else assert.equal(await notice.count(), 0);
  } finally {
    await page.context().close();
  }
}
