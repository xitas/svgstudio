'use strict';

// Saves the page in both themes at desktop and phone size to screenshots/.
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
        for (const name of ['Light', 'Dark']) {
          await page.getByRole('button', { name: `${name} theme` }).click();
          const file = path.join(OUTPUT, `${size}-${name.toLowerCase()}.png`);
          await page.screenshot({ path: file, animations: 'disabled' });
          console.log(file);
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
