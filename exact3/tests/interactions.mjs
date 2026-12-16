import assert from 'node:assert/strict';
import { mountPublication } from './publication.mjs';
import { checkCopy, stubClipboard } from './studio-input.mjs';

const desktop = { width: 1440, height: 900 };

// Check the hit owner near each edge as well as the layout box. A sibling
// overlapping a wider button must not take the extra pixels back.
export async function checkTarget(control) {
  await control.waitFor();
  const result = await control.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const cx = left + width / 2, cy = top + height / 2;
    const hits = [[-11, 0], [11, 0], [0, -11], [0, 11]].every(([x, y]) =>
      el.contains(document.elementFromPoint(cx + x, cy + y)));
    return { id: el.dataset.testid, width, height, hits };
  });
  assert.ok(result.width >= 24 && result.height >= 24 && result.hits, JSON.stringify(result));
}

export async function studioChat(browser, studio, fixture) {
  const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  try {
    await page.goto(studio + '/?connect=' + fixture + '&name=Chat%20app&viewports=Phone&skip=1');
    await page.getByTestId('toggle-chat').click();
    await page.getByTestId('chat-model').filter({ hasText: 'Test model' }).waitFor();
    // A question makes the scripted model stream a reply without editing the app.
    const question = 'A question about **blue**\n' + 'Show the palette.\n'.repeat(64).trim();
    const send = async (text) => {
      await page.getByTestId('chat-composer').fill(text);
      await page.getByTestId('chat-send').click();
    };
    await send(question);
    const transcript = page.getByTestId('chat-transcript');
    const user = transcript.getByTestId(/^chat-user-/);
    assert.equal(await user.innerText(), question);
    const reply = transcript.getByTestId(/^chat-text-/).filter({ hasText: 'palette.' });
    const blue = reply.getByText('blue', { exact: true });
    await blue.waitFor();
    assert.equal(await reply.innerText(), 'I’ll try a cooler blue palette.');
    assert.ok(await blue.evaluate((el) => Number(getComputedStyle(el).fontWeight) >= 600), 'Expected bold blue');
    const frame = page.getByTestId('canvas-stage').getByTestId(/^frame-/).first();
    const camera = () => frame.evaluate((node) => {
      const { x, y, width } = node.getBoundingClientRect();
      return [x, y, width];
    });
    const end = () => page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="chat-transcript"]');
      return el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1;
    });
    const scrollUp = async () => {
      await end();
      const before = await camera();
      await transcript.hover();
      await page.mouse.wheel(0, -200);
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="chat-transcript"]');
        return el.scrollHeight - el.clientHeight - el.scrollTop > 100;
      });
      assert.deepEqual(await camera(), before);
    };
    // The transcript must be independently reachable even when it contains
    // focusable change cards. PageUp reads history and End resumes following.
    await end();
    const conversation = page.getByRole('region', { name: 'Conversation', exact: true });
    assert.equal(await conversation.evaluate(el => el.tabIndex), 0);
    await conversation.press('PageUp');
    assert.deepEqual(await conversation.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.outlineStyle, style.outlineWidth, style.outlineColor];
    }), ['solid', '2px', 'rgb(13, 153, 255)']);
    await page.waitForFunction(() => {
      const el = document.activeElement;
      return el.dataset.testid === 'chat-transcript' && el.scrollHeight - el.clientHeight - el.scrollTop > 100;
    });
    await conversation.press('End');
    await end();
    // Sending from higher in the conversation explicitly rejoins the end.
    await scrollUp();
    await send('One more question');
    await reply.nth(1).waitFor();
    await end();
    // The scripted provider holds a slow turn until stopped. Queuing a
    // follow-up shrinks the transcript before the next answer arrives.
    await send('A slow question');
    await page.getByTestId('chat-stop').waitFor();
    await scrollUp();
    await send('Queued question');
    await page.getByTestId('chat-queued').waitFor();
    await end();
    await page.getByTestId('chat-stop').click();
    await reply.nth(2).waitFor();
    await end();
    await page.getByTestId('toggle-native').click();
    const drawer = page.getByTestId('native-drawer');
    await drawer.waitFor();
    assert.equal(await drawer.getByTestId('native-route').evaluate(el => getComputedStyle(el).fontFamily),
      'ui-monospace, monospace');
    const nativeCamera = await camera();
    const wheel = { bubbles: true, cancelable: true, deltaY: 50, ctrlKey: true };
    await drawer.dispatchEvent('wheel', wheel);
    assert.deepEqual(await camera(), nativeCamera);
    await page.getByTestId('canvas-stage').dispatchEvent('wheel', wheel);
    assert.notEqual((await camera())[2], nativeCamera[2]);
    await page.getByTestId('toggle-chat').press('c');
    await drawer.waitFor({ state: 'hidden' });
    const composer = page.getByTestId('chat-composer');
    await composer.press('c');
    assert.equal(await composer.inputValue(), 'c');
    await page.getByTestId('toggle-chat').press('c');
    await composer.waitFor({ state: 'hidden' });
  } finally {
    await page.context().close();
  }
}

async function assertToolbarSpacing(page, width) {
  const ids = ['toggle-plan', 'plan-options', 'toggle-chat', 'toggle-timeline', 'toggle-native'];
  await page.waitForFunction(({ ids, width }) => {
    const button = id => document.querySelector('[data-testid="' + id + '"]');
    const tools = ids.map(button);
    const boxes = tools.map(tool => tool.getBoundingClientRect());
    const zoom = button('appearance').getBoundingClientRect();
    const last = boxes.at(-1);
    return last.right <= width && (zoom.bottom <= last.top || zoom.left >= last.right) &&
      boxes.every((box, i) => {
        const icon = tools[i].querySelector('svg, img').getBoundingClientRect();
        return box.width >= 24 && Math.abs(box.width - boxes[0].width) < 0.1 &&
          Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2) < 0.1 &&
          (!i || Math.abs(box.left - boxes[i - 1].right - 2) < 0.1);
      });
  }, { ids, width });
}

async function checkMenuPosition(page, trigger, menu, above) {
  const button = await trigger.boundingBox();
  const box = await menu.boundingBox();
  const center = button.x + button.width / 2;
  const left = Math.max(8, Math.min(center - box.width / 2, page.viewportSize().width - box.width - 8));
  const gap = above ? button.y - box.y - box.height : box.y - button.y - button.height;
  assert.ok(Math.abs(gap - 4) < 1, `Expected a 4px menu gap, got ${gap}`);
  assert.ok(Math.abs(box.x - left) < 1, `Expected menu at ${left}, got ${box.x}`);
}

export async function studioInteractions(browser, studio) {
  const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const button = (name) => page.getByRole('button', { name, exact: true }).first();
  const focused = (el) => el.evaluate((node) => node === document.activeElement);
  try {
    await stubClipboard(page);
    await page.goto(studio);
    await button('Description').waitFor();
    await page.keyboard.press('Tab');
    assert.ok(await focused(button('Projects')), 'Tab must skip controls in closed popovers');
    const appearance = page.getByTestId('appearance');
    await appearance.press('Enter');
    const menuPanel = page.getByTestId('appearance-menu');
    await menuPanel.waitFor();
    await checkMenuPosition(page, appearance, menuPanel, true);
    await page.keyboard.press('Tab');
    assert.ok(await menuPanel.evaluate(el => el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await menuPanel.waitFor({ state: 'hidden' });
    assert.ok(await focused(appearance));
    const layout = page.getByTestId('layout-options');
    const choices = page.getByTestId('layout-menu');
    await layout.click();
    await choices.waitFor();
    await checkMenuPosition(page, layout, choices, false);
    await page.keyboard.press('Escape');
    await choices.waitFor({ state: 'hidden' });
    const projects = button('Projects');
    await projects.press('Enter');
    const projectMenu = page.getByTestId('project-menu');
    await projectMenu.waitFor();
    await checkMenuPosition(page, projects, projectMenu, false);
    await page.keyboard.press('Escape');
    await projectMenu.waitFor({ state: 'hidden' });
    await checkTarget(page.getByTestId('fold-group-screen-1'));
    await checkTarget(page.getByTestId('plan-options'));
    await checkTarget(page.getByTestId('toggle-plan'));
    for (const width of [1100, 390, desktop.width]) {
      await page.setViewportSize({ ...desktop, width });
      await assertToolbarSpacing(page, width);
      if (width === 390) {
        const plan = page.getByTestId('plan-options');
        const options = page.getByTestId('plan-menu');
        await plan.click();
        await options.waitFor();
        await checkMenuPosition(page, plan, options, true);
        await page.keyboard.press('Escape');
        await options.waitFor({ state: 'hidden' });
      }
    }
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.getByTestId('export').click();
    await checkCopy(page);
    await page.getByTestId('close-export').click();
    assert.deepEqual(errors, []);
    await button('New screen').click();
    await page.getByTestId('close-library').waitFor();
    assert.ok(await page.getByTestId('add-rectangle').evaluate((node) => !!node.closest('[inert]')));
    await page.keyboard.press('Tab');
    await page.keyboard.press('h');
    assert.ok(await page.evaluate(() => document.querySelector('[data-testid="close-library"]')
      .closest('[role="dialog"],[navigationpresentation]').contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await page.getByTestId('close-library').waitFor({ state: 'detached' });
    assert.ok(await focused(button('New screen')));
    assert.equal(await button('Pan').getAttribute('aria-pressed'), 'false');

    const menu = page.locator('#studio-menu');
    await button('Description').click({ button: 'right' });
    await menu.waitFor();
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.ok(await focused(button('Description')));
    // The decoration bitmap follows the camera without intercepting drags.
    const canvas = page.getByTestId('canvas');
    const marks = canvas.locator('canvas');
    await marks.waitFor();
    const firstInk = () => marks.evaluate((el) => {
      const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
      const offset = data.findIndex((v, i) => i % 4 === 3 && v > 0) >> 2;
      return offset < 0 ? null : [offset % el.width, Math.floor(offset / el.width)];
    });
    const start = await firstInk();
    assert.ok(start, 'expected a frame title');
    await page.mouse.move(900, 600);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(924, 616);
    await page.mouse.up({ button: 'middle' });
    assert.deepEqual(await firstInk(), [start[0] + 24, start[1] + 16]);
    await canvas.dispatchEvent('wheel', { deltaX: 24, deltaY: 16 });
    assert.deepEqual(await firstInk(), start);
    // The stage starts after the sidebar. Zoom must keep the point under the
    // pointer stationary even when a child forwards window coordinates.
    const camera = () => page.getByTestId('editor').evaluate(el =>
      ['px', 'py', 'zoom'].map(key => Number(el.getAttribute('data-probe-' + key))));
    const [x, y, zoom] = await camera();
    const wheelAt = (deltaY, modifier) => canvas.evaluate((el, { deltaY, modifier }) => {
      const box = el.closest('[data-testid="canvas-stage"]').getBoundingClientRect();
      return el.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, clientX: box.left + 320, clientY: box.top + 240,
        deltaY, [modifier]: true,
      }));
    }, { deltaY, modifier });
    assert.equal(await wheelAt(100, 'ctrlKey'), false);
    const [zx, zy, z] = await camera();
    assert.ok(zoom > 0 && Math.abs(z - zoom / 2) < 1e-6);
    assert.ok(Math.abs(zx - (320 + x) / 2) < 1e-6 && Math.abs(zy - (240 + y) / 2) < 1e-6);
    assert.equal(await wheelAt(-200, 'metaKey'), false);
    assert.deepEqual(await camera(), [x, y, zoom]);
    await page.mouse.click(1170, 890, { button: 'right' });
    await menu.waitFor();
    // Selection updates the available actions asynchronously. Allow the
    // resize observer to reposition the menu after the new rows render.
    await page.waitForFunction(() => {
      const box = document.getElementById('studio-menu').getBoundingClientRect();
      return box.left === 1170 && box.bottom === 890;
    });
    await page.setViewportSize({ width: 1024, height: 640 });
    await page.waitForFunction(() => {
      const box = document.getElementById('studio-menu').getBoundingClientRect();
      return box.width > 0 && box.right === innerWidth - 8 && box.bottom === innerHeight - 8;
    });
    await page.mouse.click(10, 10);
    await menu.waitFor({ state: 'hidden' });
    // A preview forwards a context request without a local mouse release.
    const stage = page.getByTestId('canvas-stage');
    await stage.evaluate((el) => el.dispatchEvent(new PointerEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: 320, clientY: 80,
    })));
    await menu.waitFor();
    const anchor = await menu.boundingBox();
    assert.equal(anchor.x, 320);
    assert.ok(anchor.y >= 0 && anchor.y <= 80);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.ok(await focused(stage));
    await stage.evaluate((el) => el.dispatchEvent(new PointerEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: 990, clientY: 600,
    })));
    await menu.waitFor();
    await page.waitForFunction(() => {
      const box = document.getElementById('studio-menu').getBoundingClientRect();
      return box.right === 990 && box.bottom === 600;
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('toggle-inspector').click();
    await page.getByTestId('inspector-panel').waitFor();
    await checkTarget(page.getByTestId('project-connection'));
    assert.equal(await page.getByTestId('document-name').isVisible(), false);
    await page.getByTestId('project-connection').click();
    await page.getByTestId('project-menu').waitFor();
  } finally {
    await page.close();
  }
}

export async function emberRadios(browser, origin, site) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
  page.setDefaultTimeout(8000);
  try {
    if (site) await mountPublication(page, site);
    await page.clock.install({ time: new Date('2026-11-11T23:59:30Z') });
    for (const [route, name] of [
      ['/diary', 'Day'], ['/diary/add', 'Meal'], ['/activity/log', 'Workout type'],
      ['/onboarding', 'Goal'], ['/onboarding/body', 'Activity'],
    ]) {
      await page.goto(origin + route);
      const group = page.getByRole('radiogroup', { name, exact: true });
      const buttons = group.getByRole('radio');
      const selected = group.getByRole('radio', { checked: true });
      // Wait for journal hydration and the route's initial focus before
      // exercising the keyboard from the checked control.
      await selected.click();
      const count = await buttons.count();
      assert.ok(count > 1, name);
      let index = await buttons.evaluateAll(nodes => nodes.indexOf(document.activeElement));
      assert.ok(index >= 0, name + ' did not receive focus');
      const check = async () => {
        const states = await buttons.evaluateAll(nodes =>
          nodes.map(n => [n.tabIndex, n.getAttribute('aria-checked'), n === document.activeElement]));
        assert.deepEqual(states, states.map((_, i) => i === index ? [0, 'true', true] : [-1, 'false', false]), name);
      };
      await check();
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
        index = (index + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1) + count) % count;
        await page.keyboard.press(key);
        await buttons.nth(index).and(selected).waitFor();
        await check();
      }
      await page.keyboard.press('Tab');
      assert.equal(await group.evaluate(el => el.contains(document.activeElement)), false, name);
      if (name === 'Day') {
        // The selected date can leave the week while the diary stays open.
        await group.getByTestId('day-5').click();
        await group.getByTestId('day-5').and(selected).waitFor();
        await page.keyboard.press('Tab');
        await page.clock.fastForward(61000);
        await group.getByTestId('day-12').waitFor();
        assert.equal(await selected.count(), 0);
        assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(n => n.tabIndex)), [0, -1, -1, -1, -1, -1, -1]);
        await page.keyboard.press('Shift+Tab');
        assert.ok(await group.getByTestId('day-6').evaluate(el => el === document.activeElement));
        await page.keyboard.press('ArrowRight');
        await group.getByTestId('day-7').and(selected).waitFor();
        index = 1;
        await check();
      }
    }
  } finally {
    await page.context().close();
  }
}

export async function emberInteractions(browser, origin, site) {
  const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce', colorScheme: 'dark' });
  page.setDefaultTimeout(6000);
  const id = (name) => page.getByTestId(name).first();
  const tap = (name) => id(name).click();
  const path = (name) => page.waitForURL((url) => url.pathname === name);
  const afterNavigation = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const checkSheetFocus = async () => {
    const title = page.locator('[data-sheet] > header').getByRole('heading');
    await title.waitFor();
    await afterNavigation();
    assert.ok(await title.evaluate(el => el === document.activeElement), 'Opening a sheet should focus its heading');
  };
  try {
    if (site) await mountPublication(page, site);
    await page.clock.setFixedTime(new Date('2026-11-11T21:00:00Z'));
    await page.goto(origin);
    const activity = id('see-activity');
    await activity.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await checkTarget(activity);
    await tap('add-dinner');
    await path('/diary/add');
    await checkSheetFocus();
    const backdrop = () => id('sheet-backdrop').evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await backdrop(), 'rgba(0, 0, 0, 0.2)');
    await page.reload();
    await tap('add-cancel');
    await path('/');
    await tap('tab-diary');
    await path('/diary');
    for (const target of ['remove-2026-11-11-lunch-poke', 'tab-activity']) {
      await tap('fab-diary');
      await id('add-cancel').waitFor();
      assert.ok(await id(target).evaluate((el) => !!el.closest('[inert]')), target);
      await id('add-cancel').focus();
      await page.keyboard.press('Shift+Tab');
      assert.ok(await page.evaluate(() => document.activeElement === document.body ||
        !!document.activeElement.closest('[data-sheet]')));
      const box = await id(target).boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await path('/diary');
      assert.equal(await id('diary-kcal').textContent(), '1,259');
    }
    await tap('fab-diary');
    await path('/diary/add');
    await page.reload();
    await id('add-cancel').waitFor();
    // A cold sheet route must draw its parent without enabling it.
    await id('diary-kcal').waitFor();
    assert.ok(await id('diary-kcal').evaluate(el => !!el.closest('[inert]')));
    assert.ok(await id('tabs').evaluate(el => el.inert));
    await page.keyboard.press('Escape');
    await path('/diary');
    await page.goBack();
    await path('/');
    await tap('add-dinner');
    await path('/diary/add');
    await page.reload();
    await tap('food-pizza');
    await path('/');
    await id('remaining').filter({ hasText: '747' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await tap('tab-activity');
    const log = id('log-workout-inline');
    await log.focus();
    const chart = await id('hourly').elementHandle();
    for (const width of [660, 630]) {
      await page.setViewportSize({ width, height: 950 });
      await page.waitForFunction((wide) => {
        const hourly = document.querySelector('[data-testid="hourly"]');
        const workouts = document.querySelector('[data-testid="workouts"]');
        return hourly && workouts &&
          (workouts.getBoundingClientRect().left > hourly.getBoundingClientRect().left) === wide;
      }, width >= 640);
      assert.ok(await chart.evaluate((node) => node.isConnected), 'Activity remounted the hourly chart');
      assert.ok(await log.evaluate((node) => node === document.activeElement), 'Log lost keyboard focus');
    }
    await page.keyboard.press('Enter');
    await path('/activity/log');
    await checkSheetFocus();
    assert.equal(await backdrop(), 'rgba(0, 0, 0, 0.2)');
    assert.ok(await id('log-workout').evaluate((el) => !!el.closest('[inert]')));
    assert.ok(await id('tabs').evaluate((el) => el.inert));
    await page.keyboard.press('Escape');
    await path('/activity');
    await page.waitForSelector('[data-testid="log-workout-inline"]:focus');
    await page.setViewportSize({ width: 390, height: 844 });
    // Returning from a sheet and then switching tabs must keep the tab's
    // own scroll frame. A generic inert wrapper loses that association.
    await tap('tab-diary');
    const diary = page.locator('#panel-diary [id^="content-"]').first();
    await diary.waitFor();
    // The router restores the tab's previous scroll on the next frame.
    // Let that finish before setting a new position for this visit.
    await afterNavigation();
    await diary.evaluate(el => { el.scrollTop = 200; });
    const saved = await diary.evaluate(el => el.scrollTop);
    assert.equal(saved, 200);
    await id('fab-diary').press('Enter');
    await id('add-cancel').waitFor();
    await checkSheetFocus();
    await page.keyboard.press('Escape');
    await path('/diary');
    await page.waitForSelector('[data-testid="fab-diary"]:focus');
    assert.equal(await diary.evaluate(el => el.scrollTop), saved);
    await tap('tab-activity');
    await tap('tab-diary');
    await afterNavigation();
    assert.equal(await diary.evaluate(el => el.scrollTop), saved);
    await tap('tab-profile');
    await tap('reset');
    const reset = id('confirm-reset');
    await reset.waitFor();
    const dialog = await reset.evaluate((button) => {
      const node = button.closest('dialog');
      const [a, b] = [...node.querySelectorAll('button')].map((el) => el.getBoundingClientRect());
      return {
        title: getComputedStyle(node, '::before').content,
        height: Math.min(a.height, b.height),
        gap: b.left - a.right,
        distinct: getComputedStyle(button).color !== getComputedStyle(node.querySelectorAll('button')[1]).color,
      };
    });
    assert.match(dialog.title, /Reset demo data/);
    assert.ok(dialog.height >= 36 && dialog.gap >= 8 && dialog.distinct, JSON.stringify(dialog));
  } finally {
    await page.close();
  }
}
