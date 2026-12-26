'use strict';

// Saves the page in both themes at desktop and phone size to screenshots/: empty,
// with the example, where a shape is selected, and with the points of a path, a
// gradient and a group.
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
            // The menu took the focus, which hides them.
            if (state === '-gradient') await page.getByRole('button', { name: 'Handles', exact: true }).click();
            const file = path.join(OUTPUT, `${size}${state}-${name.toLowerCase()}.png`);
            await page.screenshot({ path: file, animations: 'disabled' });
            console.log(file);
            if (isMenuOpen) await more.click();
          }
        };
        await save('-empty');
        await page.getByRole('button', { name: 'Try an example' }).click();
        const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true }).click();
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
          await tab('Shape');
          await save('');
        }

        const isPhone = size === 'phone';
        const choose = async (...names) => {
          if (isPhone) await tab('Shapes');
          for (const [i, name] of names.entries()) await page.getByRole('button', { name, exact: true }).click(i ? { modifiers: ['Shift'] } : {});
          if (isPhone) await tab('Shape');
        };
        const at = async (x, y) => {
          const box = await page.locator('.sheet').boundingBox();
          return [box.x + (x * box.width) / 480, box.y + (y * box.width) / 480];
        };
        await choose('Badge');
        const fill = page.getByRole('group', { name: 'Fill', exact: true });
        await fill.getByText('Gradient', { exact: true }).click();
        await fill.getByText('Radial').click();
        await fill.locator('.gradient-bar').click();
        await fill.locator('.gradient').scrollIntoViewIfNeeded();
        await save('-gradient');

        await page.getByRole('button', { name: 'Done' }).click();
        await page.locator('.shape-types').getByText('Path').click();
        for (const [x, y, toX, toY] of [[60, 60, 110, 20], [200, 70, 240, 130], [130, 150, 90, 160]]) {
          await page.mouse.move(...(await at(x, y)));
          await page.mouse.down();
          await page.mouse.move(...(await at(toX, toY)), { steps: 3 });
          await page.mouse.up();
        }
        await page.mouse.click(...(await at(60, 60)));
        await page.getByRole('button', { name: 'Edit points' }).click();
        await page.mouse.click(...(await at(200, 70)));
        await save('-path');

        await choose('Star', 'Ring');
        await page.locator('.arrange:visible').getByRole('button', { name: 'Group', exact: true }).click();
        if (isPhone) await tab('Shapes');
        await page.getByRole('button', { name: 'Shapes of Group' }).click();
        await page.getByRole('button', { name: 'Star', exact: true }).click();
        await save('-group');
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
