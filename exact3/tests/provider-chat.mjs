// Opt-in chat check. run.ts registers only a disposable Ember copy.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const [studio, ember, dir, provider] = process.argv.slice(2);
const { chromium } = await import(resolve(process.env.EXACT_ROOT, 'node_modules/playwright-core/index.mjs'));
const sources = async () => {
  const names = (await readdir(dir)).filter(name => /\.(contract|forma|ts)$/.test(name));
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await readFile(resolve(dir, name), 'utf8')])));
};
const before = await sources();
const file = 'app.contract';
const from = 'text "Water"';
const to = 'text "Water intake"';
assert.equal(before[file].split(from).length, 2, 'Expected one Water heading in Ember');
const after = { ...before, [file]: before[file].replace(from, to) };

// The fixture also renames a component across its declaration and caller.
// Each intermediate file on its own would fail compilation.
if (provider === 'fixture') {
  after[file] = after[file].replaceAll('Hourly', 'HourlyChart');
  after['cards.contract'] = before['cards.contract'].replace('component Hourly:', 'component HourlyChart:');
}
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(30000);
  const id = name => page.getByTestId(name);
  const today = page.locator('iframe[src*="/?__ed_frame="]').first().contentFrame();
  const error = id(/^chat-(error-|act-error|timeline-error)/).or(id('timeline-revert-error')).first();
  async function expectChange(locator) {
    await locator.or(error).first().waitFor({ timeout: 180000 });
    if (await error.isVisible()) throw Error(await error.innerText());
  }
  async function verify(expected, label) {
    assert.ok(isDeepStrictEqual(await sources(), expected),
      'Unexpected source after ' + label);
    await today.getByText(expected === before ? 'Water' : 'Water intake', { exact: true }).first().waitFor({ timeout: 180000 });
    console.log('PASS', label, 'source and live Today preview');
  }
  await page.goto(studio + '/?connect=' + ember + '&name=Ember&viewports=Phone&show=Today&skip=1');
  await verify(before, 'initial');
  await id('toggle-chat').click();
  await id('chat-model').click();
  const choice = id(new RegExp('^chat-model-' + provider + '/')).first();
  await choice.waitFor();
  console.log('Using', await choice.getAttribute('data-testid'));
  await choice.click();
  await id('chat-composer').fill('In app.contract, use edit_source to replace only ' + from + ' with ' + to +
    ' in the Water component.' + (provider === 'fixture'
      ? ' Also rename Hourly to HourlyChart in both files.'
      : ' Keep every other character and file unchanged.') + ' Save the change and reply briefly.');
  await id('chat-send').click();
  const swap = id(/^chat-undo-/);
  await expectChange(swap.filter({ hasText: 'Undo' }));
  await verify(after, 'provider edit');
  await swap.click();
  await expectChange(swap.filter({ hasText: 'Redo' }));
  await verify(before, 'chat undo');
  await swap.click();
  await expectChange(swap.filter({ hasText: 'Undo' }));
  await verify(after, 'chat redo');
  await id('chat-clear').click();
  await id('chat-empty').waitFor();
  await page.reload();
  await id('toggle-timeline').click();
  await id('timeline-point-2').click();
  await id('timeline-state').filter({ hasText: 'Applied' }).waitFor();
  await id('timeline-revert').click();
  await expectChange(id('timeline-state').filter({ hasText: 'Reverted' }));
  await verify(before, 'Timeline revert after clearing chat and reloading Studio');
} finally {
  await browser.close();
}
