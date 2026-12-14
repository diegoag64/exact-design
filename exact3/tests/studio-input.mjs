import assert from 'node:assert/strict';

// Keep the actual SDK adapter, but never touch the system clipboard.
export async function stubClipboard(page) {
  await page.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text) {
          if (window.denyCopy) {
            window.denyCopy = false;
            throw new DOMException('Clipboard blocked', 'NotAllowedError');
          }
          window.copies.push(text);
        },
      },
    });
  });
}

export async function checkCopy(page) {
  const code = await page.getByTestId('code').inputValue();
  assert.ok(code.trim().length > 0, 'Expected exported source');
  assert.deepEqual(await page.evaluate(() => window.copies), []);
  await page.evaluate(() => { window.denyCopy = true; });
  await page.getByTestId('copy-code').click();
  await page.waitForFunction(() => !window.denyCopy);
  assert.equal(await page.getByTestId('code').inputValue(), code);
  await page.getByTestId('copy-code').click();
  await page.waitForFunction(() => window.copies.length);
  assert.deepEqual(await page.evaluate(() => window.copies), [code]);
}

export async function checkTranscript(page, update) {
  const port = page.getByTestId('chat-transcript');
  const gap = () => port.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  const atEnd = () => page.waitForFunction(() => {
    const el = document.getElementById('chat-scroll');
    return el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1;
  });
  await update(24);
  await atEnd();
  await update(36);
  await atEnd();

  // A real wheel gesture must scroll the drawer without moving its parent.
  await port.hover();
  await page.mouse.wheel(0, -180);
  await page.waitForFunction(() => {
    const el = document.getElementById('chat-scroll');
    return el.scrollHeight - el.clientHeight - el.scrollTop > 100;
  });
  const reading = await port.evaluate((el) => el.scrollTop);
  await update(48);
  assert.equal(await port.evaluate((el) => el.scrollTop), reading);
  assert.ok(await gap() > 180);
  await page.getByText('pans 0', { exact: true }).waitFor();

  await port.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await atEnd();
  await update(60);
  await atEnd();
  await port.evaluate((el) => { el.style.height = '80px'; });
  await atEnd();

  // A nested button in the other drawer also shields the canvas. A direct
  // wheel on the canvas must still reach the Contract action.
  const wheel = { bubbles: true, cancelable: true, deltaY: 60 };
  await page.getByText('Refresh replies', { exact: true }).dispatchEvent('wheel', wheel);
  await page.getByTestId('stage').dispatchEvent('wheel', wheel);
  await page.getByText('pans 1', { exact: true }).waitFor();
}
