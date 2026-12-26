'use strict';

// Saves the page in both themes at desktop and phone size to screenshots/: empty,
// and with the example, where a shape is selected.
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'screenshots');
const SIZES = {
  desktop: { viewport: { width: 1280, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function main() {
  const server = createServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch();
    await Promise.all(
      Object.entries(SIZES).map(async ([size, options]) => {
        const page = await browser.newPage(options);
        await page.goto(url);
        const more = page.getByRole('button', { name: 'More actions' });
        const save = async (state, isMenuOpen = false) => {
          for (const name of ['Light', 'Dark']) {
            await more.click();
            await page.getByRole('button', { name: `${name} theme` }).click();
            if (!isMenuOpen) await more.click();
            const file = path.join(OUTPUT, `${size}${state}-${name.toLowerCase()}.png`);
            await page.screenshot({ path: file, animations: 'disabled' });
            console.log(file);
            if (isMenuOpen) await more.click();
          }
        };
        await save('-empty');
        await page.getByRole('button', { name: 'Try an example' }).click();
        const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name }).click();
        if (size === 'phone') await tab('Shapes');
        await page.getByRole('button', { name: 'Star', exact: true }).click();
        if (size === 'desktop') {
          await page.locator('.code-selected').waitFor();
          await save('');
          await save('-menu', true);
        } else {
          await save('-shapes');
          await tab('Code');
          await page.locator('.code-selected').waitFor();
          await save('-code');
          await page.getByRole('navigation', { name: 'Panels' }).getByRole('button').first().click();
          await save('');
        }
        await page.close();
      }),
    );
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
