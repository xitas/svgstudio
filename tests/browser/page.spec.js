'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');

const FILE_URL = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const DARK = 'rgb(28, 28, 28)';
const LIGHT = 'rgb(242, 242, 242)';
const DARK_SELECTED = 'rgb(232, 232, 232)';

async function checkPage(context, url, networkUrl) {
  const requests = [];
  const problems = [];
  context.on('request', (request) => requests.push(request.url()));
  context.on('weberror', (error) => problems.push(error.error().message));
  context.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  const page = await context.newPage();
  const body = page.locator('body');
  const button = (name) => page.getByRole('group', { name: 'Theme' }).getByRole('button', { name });
  const expectActive = async (active) => {
    for (const name of ['System', 'Light', 'Dark']) {
      await expect(button(name)).toHaveAttribute('aria-pressed', String(name === active));
    }
  };

  await test.step('loads and follows the system theme', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'SVGStudio' })).toBeVisible();
    await expect(page.getByText('Coming soon')).toBeVisible();
    await expectActive('System');
    await expect(body).toHaveCSS('background-color', DARK);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(body).toHaveCSS('background-color', LIGHT);
  });

  await test.step('switches theme and remembers it', async () => {
    await button('Dark').click();
    await expectActive('Dark');
    await expect(body).toHaveCSS('background-color', DARK);
    await expect(button('Dark')).toHaveCSS('background-color', DARK_SELECTED);
    await page.reload();
    await expectActive('Dark');
    await expect(body).toHaveCSS('background-color', DARK);

    await page.emulateMedia({ colorScheme: 'dark' });
    await button('Light').click();
    await page.reload();
    await expectActive('Light');
    await expect(body).toHaveCSS('background-color', LIGHT);

    await button('System').click();
    await page.reload();
    await expectActive('System');
    await expect(body).toHaveCSS('background-color', DARK);
  });

  await test.step('makes no outside request and has no errors', async () => {
    // From the page itself: browsers may change the case of a drive letter.
    const home = new URL('.', page.url()).href;
    // Firefox does not report file: loads, only network requests.
    if (url === networkUrl) expect(requests).toContain(`${home}assets/js/app.js`);
    expect(requests.filter((request) => !request.startsWith(home))).toEqual([]);
    expect(problems).toEqual([]);
  });

  await test.step('the policy blocks requests from scripts', async () => {
    // Aimed at the local test server, so nothing leaves even if this fails. Not
    // a file: address, which Firefox exempts from the policy.
    const blocked = await page.evaluate(
      (target) =>
        new Promise((resolve) => {
          document.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective));
          fetch(target, { mode: 'no-cors' }).then(() => resolve('not blocked'), () => {});
        }),
      networkUrl,
    );
    expect(blocked).toBe('connect-src');
  });
}

test('works served and from disk, and keeps everything on the device', async ({ browser, baseURL }) => {
  for (const url of [baseURL, FILE_URL]) {
    await test.step(new URL(url).protocol, async () => {
      const context = await browser.newContext();
      await checkPage(context, url, baseURL);
      await context.close();
    });
  }
});

test('fits a small phone, with targets large enough to touch', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('');
  await expect(page.getByText('Stays on this device')).toBeVisible();
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return { scrollWidth, clientWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  const buttons = await page.getByRole('button').all();
  expect(buttons).toHaveLength(3);
  for (const button of buttons) {
    const { x, width, height } = await button.boundingBox();
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    expect(x + width).toBeLessThanOrEqual(320);
  }
});
